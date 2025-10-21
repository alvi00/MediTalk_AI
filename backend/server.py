# server.py

import os
import uuid
import json
import base64
import logging
import tempfile
from io import BytesIO
from pathlib import Path
from datetime import datetime, timezone, timedelta
from typing import List, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, APIRouter, HTTPException, Request, Body, Depends, status
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, ConfigDict
from contextlib import asynccontextmanager

# PDF generation
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.lib import colors
from reportlab.lib.units import inch

# GenAI
from google import genai

# Auth
from passlib.context import CryptContext
from jose import JWTError, jwt

# -----------------------------------------------------------------------------
# Environment / Config
# -----------------------------------------------------------------------------

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "meditalk_db")

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY")
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-2.0-flash")

SECRET_KEY = os.environ.get("SECRET_KEY", "your-secret-key-here-change-in-production")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.environ.get("ACCESS_TOKEN_EXPIRE_MINUTES", "60"))

if not GEMINI_API_KEY:
    logging.warning("No GEMINI_API_KEY found; GenAI features will be disabled.")  # warn only

# -----------------------------------------------------------------------------
# Auth helpers
# -----------------------------------------------------------------------------

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
security = HTTPBearer()

def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)

def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (expires_delta or timedelta(minutes=15))
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

async def get_current_user(request: Request, credentials: HTTPAuthorizationCredentials = Depends(security)) -> dict:
    token = credentials.credentials
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        name: str = payload.get("sub")
        if name is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    except JWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    user = await request.app.state.db.users.find_one({"name": name}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    return user

# -----------------------------------------------------------------------------
# Models
# -----------------------------------------------------------------------------

class Message(BaseModel):
    role: str  # "user" | "assistant" | "system"
    content: str
    timestamp: str
    image_url: Optional[str] = None

class Conversation(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    patient_name: Optional[str] = None
    patient_age: Optional[int] = None
    patient_gender: Optional[str] = None
    user_name: Optional[str] = None  # owner
    messages: List[Message] = Field(default_factory=list)  # avoid mutable default
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class ConversationCreate(BaseModel):
    patient_name: Optional[str] = None
    patient_age: Optional[int] = None
    patient_gender: Optional[str] = None

class ChatRequest(BaseModel):
    conversation_id: str
    message: str
    end_conversation: Optional[bool] = False

class ImageAnalysisRequest(BaseModel):
    conversation_id: str
    image_base64: str
    prompt: str = "Analyze this medical report/image and provide insights about any abnormalities, test results, or medical findings."

class ReportData(BaseModel):
    patient_name: str
    patient_age: int
    patient_gender: str
    symptoms: List[str]
    possible_conditions: List[str]
    suggested_tests: List[str]
    medications: List[str] = []
    medicines: List[str] = []
    doctor_notes: str = ""

class User(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    password_hash: str
    gender: Optional[str] = None
    age: Optional[int] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class UserRegister(BaseModel):
    name: str
    password: str
    gender: Optional[str] = None
    age: Optional[int] = None

class UserLogin(BaseModel):
    name: str
    password: str

class Token(BaseModel):
    access_token: str
    token_type: str

# -----------------------------------------------------------------------------
# Helpers
# -----------------------------------------------------------------------------

def normalize_analysis(analysis: dict) -> dict:
    return {
        "symptoms": analysis.get("symptoms", []),
        "possible_conditions": analysis.get("possible_conditions")
            or analysis.get("possibleconditions", []),
        "suggested_tests": analysis.get("suggested_tests")
            or analysis.get("suggestedtests", []),
        "medications": analysis.get("medications", []),
        "medicines": analysis.get("medicines", []),
        "doctor_notes": analysis.get("doctor_notes")
            or analysis.get("doctornotes")
            or analysis.get("summary", ""),
    }

# -----------------------------------------------------------------------------
# App / Lifespan
# -----------------------------------------------------------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    mongo_client = AsyncIOMotorClient(MONGO_URL)
    app.state.mongo_client = mongo_client
    app.state.db = mongo_client[DB_NAME]

    # Indexes
    try:
        await app.state.db.users.create_index("name", unique=True)
    except Exception as e:
        logging.warning(f"User index create warning: {e}")
    try:
        await app.state.db.conversations.create_index([("user_name", 1), ("updated_at", -1)])
    except Exception as e:
        logging.warning(f"Conversations index create warning: {e}")

    # GenAI
    app.state.genai_client = None
    if GEMINI_API_KEY:
        try:
            app.state.genai_client = genai.Client(api_key=GEMINI_API_KEY)
        except Exception as e:
            logging.error(f"Gemini client init failed: {e}")
    else:
        logging.warning("GenAI disabled; set GEMINI_API_KEY to enable.")

    logging.info("Startup complete.")
    yield
    # Shutdown
    try:
        mongo_client.close()
        logging.info("MongoDB client closed.")
    except Exception as e:
        logging.warning(f"Error closing Mongo client: {e}")

app = FastAPI(lifespan=lifespan)
api_router = APIRouter(prefix="/api")

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

# -----------------------------------------------------------------------------
# Health / Root
# -----------------------------------------------------------------------------

@api_router.get("/health")
async def health():
    return {"status": "ok", "time": datetime.now(timezone.utc).isoformat()}

@app.get("/")
async def root():
    return {"message": "MediTalk AI API is running (Gemini backend)"}

# -----------------------------------------------------------------------------
# Auth Endpoints
# -----------------------------------------------------------------------------

@api_router.post("/auth/register", response_model=Token)
async def register(user_data: UserRegister, request: Request):
    db = request.app.state.db
    existing_user = await db.users.find_one({"name": user_data.name})
    if existing_user:
        raise HTTPException(status_code=400, detail="Username already registered")
    user = User(
        name=user_data.name,
        password_hash=get_password_hash(user_data.password),
        gender=user_data.gender,
        age=user_data.age,
    )
    await db.users.insert_one(user.model_dump())
    access_token = create_access_token(
        {"sub": user.name}, timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    return {"access_token": access_token, "token_type": "bearer"}

@api_router.post("/auth/login", response_model=Token)
async def login(user_credentials: UserLogin, request: Request):
    db = request.app.state.db
    user = await db.users.find_one({"name": user_credentials.name}, {"_id": 0})
    if not user or not verify_password(user_credentials.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Incorrect username or password")
    access_token = create_access_token(
        {"sub": user["name"]}, timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    return {"access_token": access_token, "token_type": "bearer"}

@api_router.get("/auth/me")
async def me(current_user: dict = Depends(get_current_user)):
    return {
        "name": current_user["name"],
        "gender": current_user.get("gender"),
        "age": current_user.get("age"),
        "created_at": current_user.get("created_at"),
    }

# -----------------------------------------------------------------------------
# Chat Threads (Dashboard)
# -----------------------------------------------------------------------------

@api_router.get("/chats")
async def get_user_chats(request: Request, current_user: dict = Depends(get_current_user)):
    db = request.app.state.db
    chats = await db.conversations.find(
        {"user_name": current_user["name"]}, {"_id": 0}
    ).sort("updated_at", -1).to_list(100)
    return {"chats": chats}

@api_router.post("/chats", response_model=Conversation)
async def create_chat(request: Request, current_user: dict = Depends(get_current_user)):
    conv = Conversation(
        patient_name=current_user["name"],
        patient_age=current_user.get("age"),
        patient_gender=current_user.get("gender"),
        user_name=current_user["name"],
    )
    await request.app.state.db.conversations.insert_one(conv.model_dump())
    return conv

# -----------------------------------------------------------------------------
# Conversations (compat with existing frontend)
# -----------------------------------------------------------------------------

@api_router.post("/conversations", response_model=Conversation)
async def create_conversation(
    input: ConversationCreate,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    conv = Conversation(
        patient_name=input.patient_name,
        patient_age=input.patient_age,
        patient_gender=input.patient_gender,
        user_name=current_user["name"],
    )
    await request.app.state.db.conversations.insert_one(conv.model_dump())
    return conv

@api_router.get("/conversations/{conversation_id}", response_model=Conversation)
async def get_conversation(conversation_id: str, request: Request, current_user: dict = Depends(get_current_user)):
    conv = await request.app.state.db.conversations.find_one(
        {"id": conversation_id, "user_name": current_user["name"]}, {"_id": 0}
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conv

# -----------------------------------------------------------------------------
# Core Chat
# -----------------------------------------------------------------------------

@api_router.post("/chat")
async def chat(body: ChatRequest, request: Request, current_user: dict = Depends(get_current_user)):
    db = request.app.state.db
    client = request.app.state.genai_client

    conv = await db.conversations.find_one(
        {"id": body.conversation_id, "user_name": current_user["name"]}, {"_id": 0}
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")

    # Save user message
    user_msg = Message(role="user", content=body.message, timestamp=datetime.now(timezone.utc).isoformat())
    conv.setdefault("messages", []).append(user_msg.model_dump())
    conv["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.conversations.update_one(
        {"id": body.conversation_id},
        {"$set": {"messages": conv["messages"], "updated_at": conv["updated_at"]}},
    )

    # End-of-conversation?
    end_phrases = ["generate summary", "finish talk", "done", "end conversation", "end of conversation"]
    is_end = bool(body.end_conversation) or any(p in body.message.lower() for p in end_phrases)

    if is_end:
        conversation_text = "\n".join(
            [f"{'Patient' if m['role']=='user' else 'AI Assistant'}: {m['content']}" for m in conv.get("messages", [])]
        )
        analysis_prompt = f"""
Analyze the following patient conversation and return JSON for these fields only:
- symptoms
- possible_conditions
- suggested_tests
- medications
- medicines
- doctor_notes

Rules:
- Populate all fields from the conversation; do not leave possible_conditions or suggested_tests empty if symptoms are present.
- medications: items the patient reported or non-prescriptive options mentioned.
- medicines: common over-the-counter options for symptom relief; avoid prescription-only drugs and keep names generic.

Conversation:
{conversation_text}
""".strip()

        analysis = {
            "symptoms": [],
            "possible_conditions": [],
            "suggested_tests": [],
            "medications": [],
            "medicines": [],
            "doctor_notes": "",
        }
        if client:
            generation_config = {
                "response_mime_type": "application/json",
                "response_schema": {
                    "type": "object",
                    "properties": {
                        "symptoms": {"type": "array", "items": {"type": "string"}},
                        "possible_conditions": {"type": "array", "items": {"type": "string"}},
                        "suggested_tests": {"type": "array", "items": {"type": "string"}},
                        "medications": {"type": "array", "items": {"type": "string"}},
                        "medicines": {"type": "array", "items": {"type": "string"}},
                        "doctor_notes": {"type": "string"},
                    },
                    "required": ["symptoms", "possible_conditions", "suggested_tests", "medications", "medicines", "doctor_notes"],
                },
            }
            try:
                resp = await client.aio.models.generate_content(
                    model=GEMINI_MODEL,
                    contents=analysis_prompt,
                    config=generation_config,
                )
                ai_text = getattr(resp, "text", str(resp))
                try:
                    parsed = json.loads(ai_text)
                    analysis = normalize_analysis(parsed)
                except Exception:
                    analysis["doctor_notes"] = ai_text.strip()
            except Exception as e:
                analysis["doctor_notes"] = f"Error generating analysis: {e}"
        else:
            analysis["doctor_notes"] = "GenAI disabled; set GEMINI_API_KEY to enable analysis."

        assistant_msg = Message(
            role="assistant",
            content="Generated final summary and medical analysis.",
            timestamp=datetime.now(timezone.utc).isoformat(),
        )
        conv["messages"].append(assistant_msg.model_dump())
        conv["updated_at"] = datetime.now(timezone.utc).isoformat()
        await db.conversations.update_one(
            {"id": body.conversation_id},
            {"$set": {"messages": conv["messages"], "updated_at": conv["updated_at"]}},
        )
        return {
            "success": True,
            "analysis": analysis,
            "should_end_conversation": True,
            "message": assistant_msg.model_dump(),
        }

    # Continue the conversation
    conversation_history = "\n".join(
        [f"{'Patient' if m['role']=='user' else 'AI'}: {m['content']}" for m in conv.get("messages", [])]
    )
    system_message = (
        "You are MediTalk AI, a knowledgeable and empathetic medical assistant. "
        "Engage naturally and ask focused medical questions to clarify symptoms and history. "
        "Avoid repeating previous questions and keep a supportive, professional tone."
    )
    prompt = f"{system_message}\nConversation:\n{conversation_history}\nPatient: {body.message}"

    ai_text = "GenAI disabled; set GEMINI_API_KEY to enable replies."
    if client:
        try:
            resp = await client.aio.models.generate_content(model=GEMINI_MODEL, contents=prompt)
            ai_text = getattr(resp, "text", str(resp))
        except Exception as e:
            ai_text = f"Error generating response: {e}"

    assistant_msg = Message(role="assistant", content=ai_text, timestamp=datetime.now(timezone.utc).isoformat())
    conv["messages"].append(assistant_msg.model_dump())
    conv["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.conversations.update_one(
        {"id": body.conversation_id},
        {"$set": {"messages": conv["messages"], "updated_at": conv["updated_at"]}},
    )
    return {"success": True, "response": ai_text, "should_end_conversation": False, "message": assistant_msg.model_dump()}

# -----------------------------------------------------------------------------
# Analyze Conversation (PDF-ready data)
# -----------------------------------------------------------------------------

@api_router.post("/analyze-conversation/{conversationid}")
async def analyze_conversation(
    conversationid: str,
    request: Request,
    note: Optional[str] = Body(None),
    current_user: dict = Depends(get_current_user),
):
    db = request.app.state.db
    client = request.app.state.genai_client

    conv = await db.conversations.find_one(
        {"id": conversationid, "user_name": current_user["name"]}, {"_id": 0}
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")

    conversation_text = "\n".join(
        [f"{'Patient' if m['role']=='user' else 'AI Assistant'}: {m['content']}" for m in conv.get("messages", [])]
    )
    analysis_prompt = f"""
Analyze the following patient conversation and return JSON for these fields only:
- symptoms
- possible_conditions
- suggested_tests
- medications
- medicines
- doctor_notes

Rules:
- Populate all fields from the conversation; do not leave possible_conditions or suggested_tests empty if symptoms are present.
- medications: items the patient reported or non-prescriptive options mentioned.
- medicines: common over-the-counter options for symptom relief; avoid prescription-only drugs and keep names generic.

Conversation:
{conversation_text}
""".strip()

    analysis = {
        "symptoms": [],
        "possible_conditions": [],
        "suggested_tests": [],
        "medications": [],
        "medicines": [],
        "doctor_notes": "",
    }
    if client:
        generation_config = {
            "response_mime_type": "application/json",
            "response_schema": {
                "type": "object",
                "properties": {
                    "symptoms": {"type": "array", "items": {"type": "string"}},
                    "possible_conditions": {"type": "array", "items": {"type": "string"}},
                    "suggested_tests": {"type": "array", "items": {"type": "string"}},
                    "medications": {"type": "array", "items": {"type": "string"}},
                    "medicines": {"type": "array", "items": {"type": "string"}},
                    "doctor_notes": {"type": "string"},
                },
                "required": ["symptoms", "possible_conditions", "suggested_tests", "medications", "medicines", "doctor_notes"],
            },
        }
        try:
            resp = await client.aio.models.generate_content(
                model=GEMINI_MODEL,
                contents=analysis_prompt,
                config=generation_config,
            )
            ai_text = getattr(resp, "text", str(resp))
            try:
                parsed = json.loads(ai_text)
                analysis = normalize_analysis(parsed)
            except Exception:
                analysis["doctor_notes"] = ai_text.strip()
        except Exception as e:
            analysis["doctor_notes"] = f"Error generating analysis: {e}"
    else:
        analysis["doctor_notes"] = "GenAI disabled; set GEMINI_API_KEY to enable analysis."

    return {"success": True, "analysis": analysis}

# -----------------------------------------------------------------------------
# Analyze Image
# -----------------------------------------------------------------------------

@api_router.post("/analyze-image")
async def analyze_image(
    body: ImageAnalysisRequest,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    db = request.app.state.db
    client = request.app.state.genai_client

    conv = await db.conversations.find_one(
        {"id": body.conversation_id, "user_name": current_user["name"]}, {"_id": 0}
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")

    image_bytes = base64.b64decode(body.image_base64)
    with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as tmpf:
        tmpf.write(image_bytes)
        tmp_path = tmpf.name

    uploaded_file = None
    if client:
        try:
            uploaded_file = await client.aio.files.upload(file=tmp_path)
        except Exception as e:
            logging.error(f"Upload failed: {e}")
    try:
        os.unlink(tmp_path)
    except Exception:
        pass

    ai_text = "GenAI disabled; set GEMINI_API_KEY to enable image analysis."
    if client and uploaded_file:
        prompt_text = f"Analyze medical image/report.\nUser prompt: {body.prompt}"
        try:
            resp = await client.aio.models.generate_content(
                model=GEMINI_MODEL,
                contents=[prompt_text, uploaded_file],
            )
            ai_text = getattr(resp, "text", str(resp))
        except Exception as e:
            ai_text = f"Error generating analysis: {e}"

    # Save messages
    preview = f"data:image/jpeg;base64,{body.image_base64[:200]}..."
    user_msg = Message(
        role="user",
        content="[Uploaded medical image/report]",
        timestamp=datetime.now(timezone.utc).isoformat(),
        image_url=preview,
    )
    assistant_msg = Message(
        role="assistant",
        content=ai_text,
        timestamp=datetime.now(timezone.utc).isoformat(),
    )
    conv.setdefault("messages", []).append(user_msg.model_dump())
    conv["messages"].append(assistant_msg.model_dump())
    conv["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.conversations.update_one(
        {"id": body.conversation_id},
        {"$set": {"messages": conv["messages"], "updated_at": conv["updated_at"]}},
    )
    return {"success": True, "analysis": ai_text, "message": assistant_msg.model_dump()}

# -----------------------------------------------------------------------------
# Generate PDF Report
# -----------------------------------------------------------------------------

@api_router.post("/generate-report")
async def generate_report(data: ReportData):
    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter, topMargin=0.5 * inch, bottomMargin=0.5 * inch)
    story = []
    styles = getSampleStyleSheet()

    title_style = ParagraphStyle(
        "Title",
        parent=styles["Heading1"],
        fontSize=24,
        textColor=colors.HexColor("#0F766E"),
        spaceAfter=30,
        alignment=1,
    )
    heading_style = ParagraphStyle(
        "Heading",
        parent=styles["Heading2"],
        fontSize=14,
        textColor=colors.HexColor("#0F766E"),
        spaceAfter=12,
        spaceBefore=12,
    )

    story.append(Paragraph("MediTalk AI - Medical Pre-Diagnosis Report", title_style))
    story.append(Spacer(1, 0.2 * inch))

    story.append(Paragraph("Patient Information", heading_style))
    patient_data = [
        ["Name:", data.patient_name],
        ["Age:", str(data.patient_age)],
        ["Gender:", data.patient_gender],
        ["Date:", datetime.now(timezone.utc).strftime("%Y-%m-%d")],
    ]
    patient_table = Table(patient_data, colWidths=[2 * inch, 4 * inch])
    patient_table.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 11),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    story.append(patient_table)
    story.append(Spacer(1, 0.3 * inch))

    story.append(Paragraph("Reported Symptoms", heading_style))
    for symptom in data.symptoms:
        story.append(Paragraph(f"• {symptom}", styles["Normal"]))
    story.append(Spacer(1, 0.2 * inch))

    story.append(Paragraph("Possible Conditions (AI Analysis)", heading_style))
    for condition in data.possible_conditions:
        story.append(Paragraph(f"• {condition}", styles["Normal"]))
    story.append(Spacer(1, 0.2 * inch))

    story.append(Paragraph("Suggested Medical Tests", heading_style))
    for test in data.suggested_tests:
        story.append(Paragraph(f"• {test}", styles["Normal"]))
    story.append(Spacer(1, 0.2 * inch))

    if data.medications:
        story.append(Paragraph("Previously Taken Medicines", heading_style))
        for med in data.medications:
            story.append(Paragraph(f"• {med}", styles["Normal"]))
        story.append(Spacer(1, 0.2 * inch))

    if data.medicines:
        story.append(Paragraph("Medicines (OTC Suggestions)", heading_style))
        for med in data.medicines:
            story.append(Paragraph(f"• {med}", styles["Normal"]))
        story.append(Spacer(1, 0.2 * inch))

    story.append(Paragraph("Patient's Health Summary", heading_style))
    story.append(Paragraph(data.doctor_notes or "[To be filled by physician]", styles["Normal"]))
    story.append(Spacer(1, 0.3 * inch))

    disclaimer_style = ParagraphStyle("Disclaimer", parent=styles["Normal"], fontSize=9, textColor=colors.grey, italic=True)
    story.append(Paragraph("Disclaimer: AI-generated pre-diagnosis only. Not medical advice.", disclaimer_style))

    doc.build(story)
    buffer.seek(0)
    return StreamingResponse(
        buffer,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename=meditalk_report_{datetime.now().strftime("%Y%m%d_%H%M%S")}.pdf'},
    )

# -----------------------------------------------------------------------------
# Mount API
# -----------------------------------------------------------------------------

app.include_router(api_router)

# -----------------------------------------------------------------------------
# Logging
# -----------------------------------------------------------------------------

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)
