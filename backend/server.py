# server.py

import os
import uuid
import json
import base64
import logging
import tempfile
from io import BytesIO
from pathlib import Path
from datetime import datetime, timezone, timedelta, date
from typing import List, Optional
from contextlib import asynccontextmanager
import io

from dotenv import load_dotenv
from fastapi import FastAPI, APIRouter, HTTPException, Request, Body, Depends, status
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, ConfigDict

# PDF
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.lib import colors

# GenAI (Gemini)
from google import genai

# Auth
from passlib.context import CryptContext
from jose import JWTError, jwt


#gtts
from gtts import gTTS 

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

AUTO_FINALIZE_ON_IMAGE = os.environ.get("AUTO_FINALIZE_ON_IMAGE", "false").lower() == "true"

if not GEMINI_API_KEY:
    logging.warning("No GEMINI_API_KEY found; GenAI features will be disabled.")

# -----------------------------------------------------------------------------
# Auth helpers
# -----------------------------------------------------------------------------

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
security = HTTPBearer()

#checks plaintext vs hashed password
def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)

#hashes passwords using bcrypt
def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)

#issues JWT tokens with optional expiry
def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (expires_delta or timedelta(minutes=15))
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

#verifies JWT from incoming request headers
async def get_current_user(request: Request, credentials: HTTPAuthorizationCredentials = Depends(security)) -> dict:
    token = credentials.credentials
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        name: str = payload.get("sub")
        role: str = payload.get("role") or "patient"
        if name is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    except JWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

    # Accept file-based doctor tokens without requiring a DB user record
    if role == "doctor":
        doc = await request.app.state.db.users.find_one({"name": name}, {"_id": 0}) or {}
        doc.setdefault("name", name)
        doc["role"] = "doctor"
        return doc

    # For non-doctor roles, require a DB user
    user = await request.app.state.db.users.find_one({"name": name}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    return user

#decorator to restrict endpoints to doctor roles
def require_doctor(user: dict):
    if user.get("role", "patient") != "doctor":
        raise HTTPException(status_code=403, detail="Doctor access required")

DOCTOR_AUTH_PATH = Path(__file__).parent / "doctor_auth.json"

def load_doctor_names() -> list[str]:
    try:
        if not DOCTOR_AUTH_PATH.exists():
            logging.warning("doctor_auth.json missing; no doctors available.")
            return []
        entries = json.loads(DOCTOR_AUTH_PATH.read_text())
        names = [e.get("name") for e in entries if isinstance(e, dict) and e.get("name")]
        logging.info(f"Loaded {len(names)} doctors: {names}")
        return names
    except Exception as e:
        logging.error(f"Failed to load doctor_auth.json: {e}")
        return []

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
    user_name: Optional[str] = None
    assigned_doctor: Optional[str] = None
    status: str = "open"
    messages: List[Message] = Field(default_factory=list)
    analysis: Optional[dict] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class ConversationCreate(BaseModel):
    patient_name: Optional[str] = None
    patient_age: Optional[int] = None
    patient_gender: Optional[str] = None
    assigned_doctor: Optional[str] = None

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
    dob: Optional[str] = None              # ISO date
    nid_number: Optional[str] = None       # unique identifier
    role: str = "patient"
    preferred_doctor: Optional[str] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class UserRegister(BaseModel):
    name: str
    password: str
    gender: Optional[str] = None
    age: Optional[int] = None
    dob: Optional[str] = None
    nid_number: Optional[str] = None
    role: Optional[str] = "patient"
    preferred_doctor: Optional[str] = None

class UserLogin(BaseModel):
    name: str
    password: str

#JWT response
class Token(BaseModel):
    access_token: str
    token_type: str

class DoctorLoginRequest(BaseModel):
    name: str
    password: str

class NIDOcrRequest(BaseModel):
    image_base64: str

class NIDOcrResponse(BaseModel):
    name: str
    dob: str
    nid_number: str
    age: int

class NIDLoginRequest(BaseModel):
    image_base64: str
    password: str


#gtts
class TTSRequest(BaseModel):
    text: str
    lang: str = "bn"  # Bengali (Bangla); use "bn-bd" for Bangladesh variant if preferred

# -----------------------------------------------------------------------------
# Helpers
# -----------------------------------------------------------------------------

def normalize_analysis(analysis: dict) -> dict:
    return {
        "symptoms": analysis.get("symptoms", []) or [],
        "possible_conditions": analysis.get("possible_conditions") or analysis.get("possibleconditions", []) or [],
        "suggested_tests": analysis.get("suggested_tests") or analysis.get("suggestedtests", []) or [],
        "medications": analysis.get("medications", []) or [],
        "medicines": analysis.get("medicines", []) or [],
        "doctor_notes": analysis.get("doctor_notes") or analysis.get("doctornotes") or analysis.get("summary", "") or "",
    }

async def compute_analysis_from_history(client: Optional[genai.Client], gemini_model: str, messages: List[dict]) -> dict:
    conversation_text = "\n".join(
        [f"{'Patient' if m.get('role')=='user' else 'AI Assistant'}: {m.get('content','')}" for m in messages]
    )
    if not client:
        return {
            "symptoms": [],
            "possible_conditions": [],
            "suggested_tests": [],
            "medications": [],
            "medicines": [],
            "doctor_notes": "GenAI disabled; set GEMINI_API_KEY to enable analysis.",
        }

    prompt = f"""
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
            model=gemini_model,
            contents=prompt,
            config=generation_config,
        )
        ai_text = getattr(resp, "text", str(resp))
        try:
            parsed = json.loads(ai_text)
            return normalize_analysis(parsed)
        except Exception:
            return {
                "symptoms": [],
                "possible_conditions": [],
                "suggested_tests": [],
                "medications": [],
                "medicines": [],
                "doctor_notes": ai_text.strip(),
            }
    except Exception as e:
        logging.error(f"GenAI analysis error: {e}")
        return {
            "symptoms": [],
            "possible_conditions": [],
            "suggested_tests": [],
            "medications": [],
            "medicines": [],
            "doctor_notes": f"Error generating analysis: {e}",
        }

def compute_age_from_iso(dob_iso: str) -> int:
    try:
        y, m, d = map(int, dob_iso.split("-"))
        today = date.today()
        return today.year - y - ((today.month, today.day) < (m, d))
    except Exception:
        return 0

# -----------------------------------------------------------------------------
# App / Lifespan
# -----------------------------------------------------------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    mongo_client = AsyncIOMotorClient(MONGO_URL)
    app.state.mongo_client = mongo_client
    app.state.db = mongo_client[DB_NAME]

    try:
        await app.state.db.users.create_index("name", unique=True)
    except Exception as e:
        logging.warning(f"User index create warning: {e}")
    try:
        await app.state.db.users.create_index("nid_number", unique=True, sparse=True)
    except Exception as e:
        logging.warning(f"NID index create warning: {e}")
    try:
        await app.state.db.conversations.create_index([("user_name", 1), ("updated_at", -1)])
        await app.state.db.conversations.create_index([("assigned_doctor", 1), ("updated_at", -1)])
    except Exception as e:
        logging.warning(f"Conversations index create warning: {e}")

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
# Auth Endpoints (patients + optional doctors)
# -----------------------------------------------------------------------------

@api_router.post("/auth/register", response_model=Token)
async def register(user_data: UserRegister, request: Request):
    db = request.app.state.db
    existing_user = await db.users.find_one({"name": user_data.name})
    if existing_user:
        raise HTTPException(status_code=400, detail="Username already registered")

    # Validate doctor selection if provided
    chosen = user_data.preferred_doctor
    if chosen:
        allowed = load_doctor_names()
        if chosen not in allowed:
            raise HTTPException(status_code=400, detail="Selected doctor is not available")

    # Enforce unique NID if supplied
    if user_data.nid_number:
        exists_nid = await db.users.find_one({"nid_number": user_data.nid_number})
        if exists_nid:
            raise HTTPException(status_code=400, detail="NID already registered")

    role = user_data.role if user_data.role in ("patient", "doctor") else "patient"

    # Compute age from dob if provided
    age = user_data.age
    if user_data.dob and not age:
        age = compute_age_from_iso(user_data.dob)

    user = User(
        name=user_data.name,
        password_hash=get_password_hash(user_data.password),
        gender=user_data.gender,
        age=age,
        dob=user_data.dob,
        nid_number=user_data.nid_number,
        role=role,
        preferred_doctor=chosen,
    )
    await db.users.insert_one(user.model_dump())
    access_token = create_access_token({"sub": user.name}, timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES))
    return {"access_token": access_token, "token_type": "bearer"}

@api_router.post("/auth/login", response_model=Token)
async def login(user_credentials: UserLogin, request: Request):
    db = request.app.state.db
    user = await db.users.find_one({"name": user_credentials.name}, {"_id": 0})
    if not user or not verify_password(user_credentials.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Incorrect username or password")
    access_token = create_access_token({"sub": user["name"]}, timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES))
    return {"access_token": access_token, "token_type": "bearer"}

@api_router.get("/auth/me")
async def me(current_user: dict = Depends(get_current_user)):
    return {
        "name": current_user["name"],
        "gender": current_user.get("gender"),
        "age": current_user.get("age"),
        "dob": current_user.get("dob"),
        "nid_number": current_user.get("nid_number"),
        "created_at": current_user.get("created_at"),
        "role": current_user.get("role", "patient"),
        "preferred_doctor": current_user.get("preferred_doctor"),
    }

# NID OCR for sign-up prefilling
@api_router.post("/auth/ocr-nid", response_model=NIDOcrResponse)
async def ocr_nid(body: NIDOcrRequest, request: Request):
    client = request.app.state.genai_client
    if not client:
        raise HTTPException(status_code=503, detail="OCR temporarily unavailable")

    payload = body.image_base64.split(",", 1)[1] if body.image_base64.startswith("data:") else body.image_base64
    try:
        _ = base64.b64decode(payload)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid image_base64: {e}")

    with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as tmpf:
        tmpf.write(base64.b64decode(payload))
        tmp_path = tmpf.name

    uploaded = None
    try:
        uploaded = await client.aio.files.upload(file=tmp_path)
    except Exception as e:
        logging.error(f"NID upload failed: {e}")
    finally:
        try:
            os.unlink(tmp_path)
        except Exception:
            pass

    schema = {
        "type":"object",
        "properties":{
            "name":{"type":"string"},
            "dob":{"type":"string"},
            "nid_number":{"type":"string"}
        },
        "required":["name","dob","nid_number"]
    }
    config = {"response_mime_type":"application/json","response_schema":schema}

    if not uploaded:
        raise HTTPException(status_code=503, detail="OCR file upload failed")

    prompt = (
        "Extract ONLY JSON fields from this Bangladesh NID: name (as printed in English if present), "
        "dob (date of birth), nid_number (digits only). No extra keys."
    )
    try:
        resp = await client.aio.models.generate_content(model=GEMINI_MODEL, contents=[prompt, uploaded], config=config)
        data = json.loads(getattr(resp, "text", "{}"))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"OCR error: {e}")

    name = (data.get("name") or "").strip()
    dob_raw = (data.get("dob") or "").strip()
    nid_raw = (data.get("nid_number") or "").strip()
    nid_digits = "".join(ch for ch in nid_raw if ch.isdigit())

    # Normalize DOB to ISO
    def to_iso(s: str) -> str:
        for fmt in ("%d %b %Y","%d-%m-%Y","%Y-%m-%d","%d/%m/%Y","%d %B %Y"):
            try:
                return datetime.strptime(s, fmt).date().isoformat()
            except Exception:
                continue
        return ""
    dob_iso = to_iso(dob_raw)
    if not (name and dob_iso and nid_digits):
        raise HTTPException(status_code=422, detail="Could not reliably read NID fields")

    age = compute_age_from_iso(dob_iso)
    return {"name": name, "dob": dob_iso, "nid_number": nid_digits, "age": age}

# Login with NID photo + password
@api_router.post("/auth/login-nid", response_model=Token)
async def login_nid(payload: NIDLoginRequest, request: Request):
    ocr = await ocr_nid(NIDOcrRequest(image_base64=payload.image_base64), request)  # returns dict
    nid = ocr["nid_number"]  # dict key, not attribute
    db = request.app.state.db
    user = await db.users.find_one({"nid_number": nid}, {"_id": 0})
    if not user or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Incorrect NID or password")
    token = create_access_token({"sub": user["name"]}, timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES))
    return {"access_token": token, "token_type": "bearer"}

# -----------------------------------------------------------------------------
# Doctors Directory (PUBLIC)
# -----------------------------------------------------------------------------

@api_router.get("/doctors")
async def list_doctors():
    names = load_doctor_names()
    return {"doctors": [{"name": n} for n in names]}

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
        assigned_doctor=current_user.get("preferred_doctor") or None,
    )
    await request.app.state.db.conversations.insert_one(conv.model_dump())
    return conv

# -----------------------------------------------------------------------------
# Conversations (patient)
# -----------------------------------------------------------------------------

@api_router.post("/conversations", response_model=Conversation)
async def create_conversation(
    input: ConversationCreate,
    request: Request,
    current_user: dict = Depends(get_current_user),
):
    assigned = input.assigned_doctor or current_user.get("preferred_doctor") or None
    conv = Conversation(
        patient_name=input.patient_name,
        patient_age=input.patient_age,
        patient_gender=input.patient_gender,
        user_name=current_user["name"],
        assigned_doctor=assigned,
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

@api_router.post("/conversations/{conversation_id}/finalize")
async def finalize_conversation(conversation_id: str, request: Request, current_user: dict = Depends(get_current_user)):
    db = request.app.state.db
    client = request.app.state.genai_client
    conv = await db.conversations.find_one(
        {"id": conversation_id, "user_name": current_user["name"]}, {"_id": 0}
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")

    # Always complement missing fields from chat history
    conv["analysis"] = conv.get("analysis") or {}
    hist = await compute_analysis_from_history(client, GEMINI_MODEL, conv.get("messages", []))
    hist = normalize_analysis(hist or {})
    need = ["symptoms","possible_conditions","suggested_tests","medications","medicines","doctor_notes"]
    for k in need:
        if not conv["analysis"].get(k):
            conv["analysis"][k] = hist.get(k) or ([] if k != "doctor_notes" else "")

    conv["status"] = "sent_to_doctor"
    conv["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.conversations.update_one(
        {"id": conv["id"]},
        {"$set": {"analysis": conv["analysis"], "status": conv["status"], "updated_at": conv["updated_at"]}},
    )
    return {"success": True}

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

    user_msg = Message(role="user", content=body.message, timestamp=datetime.now(timezone.utc).isoformat())
    conv.setdefault("messages", []).append(user_msg.model_dump())
    conv["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.conversations.update_one(
        {"id": body.conversation_id},
        {"$set": {"messages": conv["messages"], "updated_at": conv["updated_at"]}},
    )

    end_phrases = ["generate summary", "finish talk", "done", "end conversation", "end of conversation"]
    is_end = bool(body.end_conversation) or any(p in body.message.lower() for p in end_phrases)

    if is_end:
        analysis = await compute_analysis_from_history(client, GEMINI_MODEL, conv.get("messages", []))
        conv["analysis"] = analysis
        assistant_msg = Message(
            role="assistant",
            content="Thanks for the conversation. Your information has been sent to your doctor.",
            timestamp=datetime.now(timezone.utc).isoformat(),
        )
        conv["messages"].append(assistant_msg.model_dump())
        conv["status"] = "sent_to_doctor"
        conv["updated_at"] = datetime.now(timezone.utc).isoformat()
        await db.conversations.update_one(
            {"id": body.conversation_id},
            {"$set": {"messages": conv["messages"], "updated_at": conv["updated_at"], "analysis": conv["analysis"], "status": conv["status"]}},
        )
        return {"success": True, "should_end_conversation": True, "message": assistant_msg.model_dump()}

    system_message = (
        "You are MediTalk AI, a knowledgeable and empathetic medical assistant. "
        "Engage naturally and ask focused medical questions to clarify symptoms and history. "
        "Avoid repeating previous questions and keep a supportive, professional tone."
        "Respond in plain text only, without asterisks, markdown, or special symbols for emphasis."
    )
    conversation_history = "\n".join([f"{'Patient' if m['role']=='user' else 'AI'}: {m['content']}" for m in conv.get("messages", [])])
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
# gtts
# -----------------------------------------------------------------------------
@api_router.post("/tts")
async def tts_gtts(request: TTSRequest):
    try:
        # Create gTTS instance for Bangla audio
        tts = gTTS(text=request.text, lang=request.lang, slow=False)  # slow=True for slower speech
        
        # Write MP3 to BytesIO for streaming (no disk file)
        fp = io.BytesIO()
        tts.write_to_fp(fp)
        fp.seek(0)  # Reset pointer
        
        return StreamingResponse(
            fp,
            media_type="audio/mpeg",
            headers={
                "Content-Disposition": "inline; filename=response.mp3",
                "Cache-Control": "no-cache"
            }
        )
    except Exception as e:
        logging.error(f"gTTS error: {e}")
        raise HTTPException(status_code=500, detail="gTTS failed—check internet or text length")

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

    # Normalize base64 (strip data URL if present)
    payload = body.image_base64 or ""
    if payload.startswith("data:"):
        try:
            payload = payload.split(",", 1)[1]
        except Exception:
            pass
    try:
        image_bytes = base64.b64decode(payload)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid image_base64: {e}")

    image_data_url = f"data:image/jpeg;base64,{payload}"

    # Temp file upload for multimodal model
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

    # Ask for structured JSON that matches UI
    schema = {
        "type": "object",
        "properties": {
            "symptoms": {"type": "array", "items": {"type": "string"}},
            "possible_conditions": {"type": "array", "items": {"type": "string"}},
            "suggested_tests": {"type": "array", "items": {"type": "string"}},
            "medications": {"type": "array", "items": {"type": "string"}},
            "medicines": {"type": "array", "items": {"type": "string"}},
            "doctor_notes": {"type": "string"},
        },
        "required": ["symptoms","possible_conditions","suggested_tests","medications","medicines","doctor_notes"],
    }
    generation_config = {"response_mime_type": "application/json", "response_schema": schema}

    parsed = None
    ai_raw = "GenAI disabled; set GEMINI_API_KEY to enable image analysis."
    if client and uploaded_file:
        prompt_text = (
            "From this medical report/photo, extract ONLY the following fields as JSON: "
            "symptoms, possible_conditions, suggested_tests, medications, medicines, doctor_notes. "
            "Put exact prescription names and strengths in 'medications' and general OTC options in 'medicines'. "
            "No explanations."
        )
        try:
            resp = await client.aio.models.generate_content(
                model=GEMINI_MODEL,
                contents=[prompt_text, uploaded_file],
                config=generation_config,
            )
            ai_raw = getattr(resp, "text", str(resp))
            parsed = json.loads(ai_raw)
        except Exception as e:
            ai_raw = f"Error generating analysis: {e}"

    # Build analysis from image first
    image_analysis = normalize_analysis(parsed or {})
    analysis = conv.get("analysis") or {}

    def merge_list(a, b):
        return sorted({*(a or []), *(b or [])})

    analysis["symptoms"] = merge_list(analysis.get("symptoms"), image_analysis.get("symptoms"))
    analysis["possible_conditions"] = merge_list(analysis.get("possible_conditions"), image_analysis.get("possible_conditions"))
    analysis["suggested_tests"] = merge_list(analysis.get("suggested_tests"), image_analysis.get("suggested_tests"))
    analysis["medications"] = merge_list(analysis.get("medications"), image_analysis.get("medications"))
    analysis["medicines"] = merge_list(analysis.get("medicines"), image_analysis.get("medicines"))
    if not analysis.get("doctor_notes"):
        analysis["doctor_notes"] = image_analysis.get("doctor_notes") or ""
    analysis["last_image_analysis"] = ai_raw

    # Also merge chat-derived fields so symptoms/tests populate even without finalize
    hist = await compute_analysis_from_history(client, GEMINI_MODEL, conv.get("messages", []))
    hist = normalize_analysis(hist or {})
    analysis["symptoms"] = merge_list(analysis.get("symptoms"), hist.get("symptoms"))
    analysis["suggested_tests"] = merge_list(analysis.get("suggested_tests"), hist.get("suggested_tests"))
    analysis["possible_conditions"] = merge_list(analysis.get("possible_conditions"), hist.get("possible_conditions"))
    analysis["medications"] = merge_list(analysis.get("medications"), hist.get("medications"))
    analysis["medicines"] = merge_list(analysis.get("medicines"), hist.get("medicines"))
    if not analysis.get("doctor_notes"):
        analysis["doctor_notes"] = hist.get("doctor_notes") or ""

    conv["analysis"] = analysis

    # Messages: show image and brief acknowledgment to patient
    user_msg = Message(
        role="user",
        content="",
        timestamp=datetime.now(timezone.utc).isoformat(),
        image_url=image_data_url,
    )
    safe_text = "ধন্যবাদ—আপনার ডকুমেন্টটি পর্যালোচনা করা হয়েছে; কোনও বিষয়ে মনোযোগ দেওয়ার প্রয়োজন হলে আপনার কেয়ার টিম ফলোআপ করবে।"
    assistant_msg = Message(
        role="assistant",
        content=safe_text,
        timestamp=datetime.now(timezone.utc).isoformat(),
    )

    conv.setdefault("messages", []).append(user_msg.model_dump())
    conv["messages"].append(assistant_msg.model_dump())

    if AUTO_FINALIZE_ON_IMAGE:
        conv["status"] = "sent_to_doctor"

    conv["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.conversations.update_one(
        {"id": body.conversation_id},
        {"$set": {
            "messages": conv["messages"],
            "updated_at": conv["updated_at"],
            "analysis": conv["analysis"],
            **({"status": conv["status"]} if AUTO_FINALIZE_ON_IMAGE else {}),
        }},
    )

    return {"success": True, "message": assistant_msg.model_dump()}

# -----------------------------------------------------------------------------
# Analyze Conversation (doctor-only)
# -----------------------------------------------------------------------------

@api_router.post("/analyze-conversation/{conversationid}")
async def analyze_conversation(
    conversationid: str,
    request: Request,
    note: Optional[str] = Body(None),
    current_user: dict = Depends(get_current_user),
):
    require_doctor(current_user)
    db = request.app.state.db
    client = request.app.state.genai_client

    conv = await db.conversations.find_one(
        {"id": conversationid, "assigned_doctor": current_user["name"]}, {"_id": 0}
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")

    analysis = conv.get("analysis") or await compute_analysis_from_history(client, GEMINI_MODEL, conv.get("messages", []))
    conv["analysis"] = analysis
    conv["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.conversations.update_one({"id": conv["id"]}, {"$set": {"analysis": conv["analysis"], "updated_at": conv["updated_at"]}})
    return {"success": True, "analysis": analysis}

# -----------------------------------------------------------------------------
# Doctor Review + PDF
# -----------------------------------------------------------------------------

def build_pdf(conversation: dict, note: Optional[str] = None) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=48, rightMargin=48, topMargin=48, bottomMargin=48)
    styles = getSampleStyleSheet()
    elements = []

    title_style = styles["Heading1"]
    para_style = styles["BodyText"]

    elements.append(Paragraph("MediTalk AI Conversation Summary", title_style))
    elements.append(Spacer(1, 12))

    meta_data = [
        ["Patient Name", conversation.get("patient_name") or "-"],
        ["Age", str(conversation.get("patient_age") or "-")],
        ["Gender", conversation.get("patient_gender") or "-"],
        ["Conversation ID", conversation.get("id")],
        ["Assigned Doctor", conversation.get("assigned_doctor") or "-"],
        ["Status", conversation.get("status") or "-"],
        ["Created At", conversation.get("created_at")],
        ["Updated At", conversation.get("updated_at")],
    ]
    table = Table(meta_data, hAlign="LEFT", colWidths=[160, 330])
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.lightgrey),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.black),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.grey),
        ("FONTNAME", (0, 0), (-1, -1), "Helvetica"),
        ("FONTSIZE", (0, 0), (-1, -1), 10),
        ("BACKGROUND", (0, 1), (-1, -1), colors.whitesmoke),
    ]))
    elements.append(table)
    elements.append(Spacer(1, 12))

    analysis = conversation.get("analysis") or {}
    if note:
        analysis["doctor_notes"] = note

    def list_section(title: str, items: List[str]):
        elements.append(Paragraph(title, styles["Heading2"]))
        if not items:
            elements.append(Paragraph("-", para_style))
        else:
            for it in items:
                elements.append(Paragraph(f"• {it}", para_style))
        elements.append(Spacer(1, 8))

    list_section("Reported Symptoms", analysis.get("symptoms", []))
    list_section("Possible Conditions", analysis.get("possible_conditions", []))
    list_section("Suggested Medical Tests", analysis.get("suggested_tests", []))
    list_section("Previously Taken Medicines", analysis.get("medications", []))
    list_section("Medicines (OTC Suggestions)", analysis.get("medicines", []))

    elements.append(Paragraph("Doctor Notes", styles["Heading2"]))
    elements.append(Paragraph(analysis.get("doctor_notes") or "", para_style))

    doc.build(elements)
    pdf_bytes = buf.getvalue()
    buf.close()
    return pdf_bytes

@api_router.get("/doctor/conversations")
async def doctor_conversations(request: Request, search: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    require_doctor(current_user)
    db = request.app.state.db
    query = {
        "assigned_doctor": current_user["name"],
        "status": {"$in": ["sent_to_doctor", "reviewed"]}
    }
    if search:
        query["patient_name"] = {"$regex": search, "$options": "i"}
    items = await db.conversations.find(query, {"_id": 0}).sort("updated_at", -1).to_list(100)
    return {"items": items}

@api_router.get("/doctor/conversations/{conversation_id}")
async def doctor_get_conversation(conversation_id: str, request: Request, current_user: dict = Depends(get_current_user)):
    require_doctor(current_user)
    conv = await request.app.state.db.conversations.find_one(
        {"id": conversation_id, "assigned_doctor": current_user["name"]}, {"_id": 0}
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conv

@api_router.post("/doctor/conversations/{conversation_id}/analysis")
async def doctor_update_analysis(
    conversation_id: str,
    request: Request,
    data: dict = Body(...),
    current_user: dict = Depends(get_current_user),
):
    require_doctor(current_user)
    db = request.app.state.db
    conv = await db.conversations.find_one(
        {"id": conversation_id, "assigned_doctor": current_user["name"]}, {"_id": 0}
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    conv["analysis"] = normalize_analysis(data or {})
    conv["status"] = "reviewed"
    conv["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.conversations.update_one(
        {"id": conv["id"]},
        {"$set": {"analysis": conv["analysis"], "status": conv["status"], "updated_at": conv["updated_at"]}},
    )
    return {"success": True}

@api_router.get("/doctor/conversations/{conversation_id}/report")
async def doctor_report(conversation_id: str, request: Request, current_user: dict = Depends(get_current_user)):
    require_doctor(current_user)
    conv = await request.app.state.db.conversations.find_one(
        {"id": conversation_id, "assigned_doctor": current_user["name"]}, {"_id": 0}
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    pdf_bytes = build_pdf(conv, note=conv.get("analysis", {}).get("doctor_notes"))
    filename = f"meditalk_summary_{conversation_id}.pdf"
    headers = {
        "Content-Disposition": f'attachment; filename="{filename}"',
        "Content-Type": "application/pdf",
    }
    return StreamingResponse(BytesIO(pdf_bytes), media_type="application/pdf", headers=headers)

# -----------------------------------------------------------------------------
# File-based Doctor Auth (separate router)
# -----------------------------------------------------------------------------

auth_router = APIRouter(prefix="/api/auth", tags=["auth"])

@auth_router.post("/doctor/login", response_model=Token)
async def doctor_login(payload: DoctorLoginRequest = Body(...)):
    if not DOCTOR_AUTH_PATH.exists():
        raise HTTPException(status_code=500, detail="doctor_auth.json missing")
    try:
        allowed = json.loads(DOCTOR_AUTH_PATH.read_text())
    except Exception:
        raise HTTPException(status_code=500, detail="Failed to read doctor_auth.json")
    match = next((u for u in allowed if u.get("name") == payload.name), None)
    if not match or match.get("password") != payload.password:
        raise HTTPException(status_code=401, detail="Invalid credentials")
    token = create_access_token(
        data={"sub": payload.name, "role": "doctor"},
        expires_delta=timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
    )
    return {"access_token": token, "token_type": "bearer"}

# -----------------------------------------------------------------------------
# Mount Routers
# -----------------------------------------------------------------------------

app.include_router(api_router)
app.include_router(auth_router)

# -----------------------------------------------------------------------------
# Logging
# -----------------------------------------------------------------------------

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)