# server.py

from fastapi import FastAPI, APIRouter, HTTPException, Request
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
from pathlib import Path
import os, logging, uuid, json, re, base64, tempfile
from datetime import datetime, timezone
from typing import List, Optional
from pydantic import BaseModel, Field, ConfigDict
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.lib import colors
from io import BytesIO
from fastapi.responses import StreamingResponse
from contextlib import asynccontextmanager
from fastapi import Body
from google import genai

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

MONGO_URL = os.environ.get('MONGO_URL', 'mongodb://localhost:27017')
DB_NAME = os.environ.get('DB_NAME', 'meditalk_db')
GEMINI_API_KEY = os.environ.get('GEMINI_API_KEY')
GEMINI_MODEL = os.environ.get('GEMINI_MODEL', 'gemini-2.0-flash')

if not GEMINI_API_KEY:
    logging.warning("No Gemini API key found. Set GEMINI_API_KEY in .env")

@asynccontextmanager
async def lifespan(app: FastAPI):
    mongo_client = AsyncIOMotorClient(MONGO_URL)
    app.state.mongo_client = mongo_client
    app.state.db = mongo_client[DB_NAME]
    app.state.genai_client = genai.Client(api_key=GEMINI_API_KEY)
    logging.info("Startup complete: MongoDB and Gemini client initialized.")
    yield
    try:
        mongo_client.close()
        logging.info("MongoDB client closed.")
    except Exception as e:
        logging.warning(f"Error closing Mongo client: {e}")
    logging.info("Shutdown complete.")

app = FastAPI(lifespan=lifespan)
api_router = APIRouter(prefix="/api")

# ---------------- Models ----------------
class Message(BaseModel):
    role: str
    content: str
    timestamp: str
    image_url: Optional[str] = None

class Conversation(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    patient_name: Optional[str] = None
    patient_age: Optional[int] = None
    patient_gender: Optional[str] = None
    messages: List[Message] = []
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

# ---------------- Helpers ----------------
def normalize_analysis(analysis: dict) -> dict:
    return {
        "symptoms": analysis.get("symptoms", []),
        "possible_conditions": analysis.get("possible_conditions") or analysis.get("possibleconditions", []),
        "suggested_tests": analysis.get("suggested_tests") or analysis.get("suggestedtests", []),
        "medications": analysis.get("medications", []),
        "medicines": analysis.get("medicines", []),
        "doctor_notes": analysis.get("doctor_notes") or analysis.get("doctornotes") or analysis.get("summary", "")
    }

# ---------------- Routes ----------------
@api_router.get("/")
async def root():
    return {"message": "MediTalk AI API is running (Gemini backend)"}

@api_router.post("/conversations", response_model=Conversation)
async def create_conversation(input: ConversationCreate, request: Request):
    conv = Conversation(
        patient_name=input.patient_name,
        patient_age=input.patient_age,
        patient_gender=input.patient_gender
    )
    await request.app.state.db.conversations.insert_one(conv.model_dump())
    return conv

@api_router.get("/conversations/{conversation_id}", response_model=Conversation)
async def get_conversation(conversation_id: str, request: Request):
    conv = await request.app.state.db.conversations.find_one({"id": conversation_id}, {"_id": 0})
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conv

@api_router.post("/chat")
async def chat(body: ChatRequest, request: Request):
    db = request.app.state.db
    client = request.app.state.genai_client
    conv = await db.conversations.find_one({"id": body.conversation_id}, {"_id": 0})
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")

    # Save user message
    user_msg = Message(role="user", content=body.message, timestamp=datetime.now(timezone.utc).isoformat())
    conv.setdefault('messages', []).append(user_msg.model_dump())
    conv['updated_at'] = datetime.now(timezone.utc).isoformat()
    await db.conversations.update_one(
        {"id": body.conversation_id},
        {"$set": {"messages": conv['messages'], "updated_at": conv['updated_at']}}
    )

    # End-of-conversation
    end_phrases = ["generate summary", "finish talk", "done", "end conversation", "end of conversation"]
    is_end = bool(body.end_conversation) or any(p in body.message.lower() for p in end_phrases)

    if is_end:
        conversation_text = "\n".join(
            [f"{'Patient' if m['role']=='user' else 'AI Assistant'}: {m['content']}" for m in conv.get('messages', [])]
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
"""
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
                "doctor_notes": {"type": "string"}
                },
                "required": [
                "symptoms",
                "possible_conditions",
                "suggested_tests",
                "medications",
                "medicines",
                "doctor_notes"
                ]
            }
        }
        resp = await client.aio.models.generate_content(
            model=GEMINI_MODEL,
            contents=analysis_prompt,
            config=generation_config
        )
        ai_text = getattr(resp, "text", str(resp))
        try:
            analysis_data = json.loads(ai_text)
        except Exception:
            analysis_data = {
                "symptoms": [],
                "possible_conditions": [],
                "suggested_tests": [],
                "medications": [],
                "doctor_notes": ai_text.strip()
            }
        analysis_data = normalize_analysis(analysis_data)

        assistant_msg = Message(
            role="assistant",
            content="Generated final summary and medical analysis.",
            timestamp=datetime.now(timezone.utc).isoformat()
        )
        conv['messages'].append(assistant_msg.model_dump())
        conv['updated_at'] = datetime.now(timezone.utc).isoformat()
        await db.conversations.update_one(
            {"id": body.conversation_id},
            {"$set": {"messages": conv['messages'], "updated_at": conv['updated_at']}}
        )
        return {"success": True, "analysis": analysis_data, "should_end_conversation": True, "message": assistant_msg.model_dump()}

    # Continue conversation
    conversation_history = "\n".join(
        [f"{'Patient' if m['role']=='user' else 'AI'}: {m['content']}" for m in conv.get('messages', [])]
    )
    system_message = (
        "You are MediTalk AI, a knowledgeable and empathetic medical assistant. "
        "Engage in the conversation naturally while asking relevant, focused medical questions "
        "to clarify symptoms and patient history. Avoid repeating previously asked questions. "
        "Maintain a supportive, clear, and professional tone throughout the interaction."
    )
    prompt = f"{system_message}\nConversation:\n{conversation_history}\nPatient: {body.message}"
    resp = await client.aio.models.generate_content(model=GEMINI_MODEL, contents=prompt)
    ai_text = getattr(resp, "text", str(resp))
    assistant_msg = Message(role="assistant", content=ai_text, timestamp=datetime.now(timezone.utc).isoformat())
    conv['messages'].append(assistant_msg.model_dump())
    conv['updated_at'] = datetime.now(timezone.utc).isoformat()
    await db.conversations.update_one(
        {"id": body.conversation_id},
        {"$set": {"messages": conv['messages'], "updated_at": conv['updated_at']}}
    )
    return {"success": True, "response": ai_text, "should_end_conversation": False, "message": assistant_msg.model_dump()}

@api_router.post("/analyze-conversation/{conversationid}")
async def analyze_conversation(conversationid: str, request: Request, note: Optional[str] = Body(None)):
    db = request.app.state.db
    client = request.app.state.genai_client
    conv = await db.conversations.find_one({"id": conversationid}, {"_id": 0})
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")

    conversation_text = "\n".join(
        [f"{'Patient' if m['role']=='user' else 'AI Assistant'}: {m['content']}" for m in conv.get('messages', [])]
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
"""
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
            "doctor_notes": {"type": "string"}
            },
            "required": [
            "symptoms",
            "possible_conditions",
            "suggested_tests",
            "medications",
            "medicines",
            "doctor_notes"
            ]
        }
    }
    resp = await client.aio.models.generate_content(
        model=GEMINI_MODEL,
        contents=analysis_prompt,
        config=generation_config
    )
    ai_text = getattr(resp, "text", str(resp))
    try:
        analysis = json.loads(ai_text)
    except Exception:
        analysis = {
            "symptoms": [],
            "possible_conditions": [],
            "suggested_tests": [],
            "medications": [],
            "doctor_notes": ai_text.strip()
        }
    analysis = normalize_analysis(analysis)
    return {"success": True, "analysis": analysis}

@api_router.post("/analyze-image")
async def analyze_image(body: ImageAnalysisRequest, request: Request):
    db = request.app.state.db
    client = request.app.state.genai_client
    conv = await db.conversations.find_one({"id": body.conversation_id}, {"_id": 0})
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")

    image_bytes = base64.b64decode(body.image_base64)
    with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as tmpf:
        tmpf.write(image_bytes)
        tmp_path = tmpf.name
    try:
        uploaded_file = await client.aio.files.upload(file=tmp_path)
    finally:
        try:
            os.unlink(tmp_path)
        except:
            pass

    prompt_text = f"Analyze medical image/report.\nUser prompt: {body.prompt}"
    resp = await client.aio.models.generate_content(model=GEMINI_MODEL, contents=[prompt_text, uploaded_file])
    ai_text = getattr(resp, "text", str(resp))

    preview = f"data:image/jpeg;base64,{body.image_base64[:200]}..."
    user_msg = Message(role="user", content="[Uploaded medical image/report]", timestamp=datetime.now(timezone.utc).isoformat(), image_url=preview)
    assistant_msg = Message(role="assistant", content=ai_text, timestamp=datetime.now(timezone.utc).isoformat())
    conv.setdefault('messages', []).append(user_msg.model_dump())
    conv['messages'].append(assistant_msg.model_dump())
    conv['updated_at'] = datetime.now(timezone.utc).isoformat()
    await db.conversations.update_one({"id": body.conversation_id}, {"$set": {"messages": conv['messages'], "updated_at": conv['updated_at']}})
    return {"success": True, "analysis": ai_text, "message": assistant_msg.model_dump()}

@api_router.post("/generate-report")
async def generate_report(data: ReportData):
    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter, topMargin=0.5*inch, bottomMargin=0.5*inch)
    story = []
    styles = getSampleDocTemplateStyles = getSampleStyleSheet()
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle('Title', parent=styles['Heading1'], fontSize=24, textColor=colors.HexColor('#0F766E'), spaceAfter=30, alignment=1)
    heading_style = ParagraphStyle('Heading', parent=styles['Heading2'], fontSize=14, textColor=colors.HexColor('#0F766E'), spaceAfter=12, spaceBefore=12)

    story.append(Paragraph("MediTalk AI - Medical Pre-Diagnosis Report", title_style))
    story.append(Spacer(1, 0.2*inch))

    story.append(Paragraph("Patient Information", heading_style))
    patient_data = [
        ['Name:', data.patient_name],
        ['Age:', str(data.patient_age)],
        ['Gender:', data.patient_gender],
        ['Date:', datetime.now(timezone.utc).strftime('%Y-%m-%d')]
    ]
    patient_table = Table(patient_data, colWidths=[2*inch, 4*inch])
    patient_table.setStyle(TableStyle([
        ('FONTNAME', (0,0),(0,-1),'Helvetica-Bold'),
        ('FONTSIZE',(0,0),(-1,-1),11),
        ('BOTTOMPADDING',(0,0),(-1,-1),8)
    ]))
    story.append(patient_table)
    story.append(Spacer(1, 0.3*inch))

    story.append(Paragraph("Reported Symptoms", heading_style))
    for symptom in data.symptoms:
        story.append(Paragraph(f"• {symptom}", styles['Normal']))
    story.append(Spacer(1,0.2*inch))

    story.append(Paragraph("Possible Conditions (AI Analysis)", heading_style))
    for condition in data.possible_conditions:
        story.append(Paragraph(f"• {condition}", styles['Normal']))
    story.append(Spacer(1,0.2*inch))

    story.append(Paragraph("Suggested Medical Tests", heading_style))
    for test in data.suggested_tests:
        story.append(Paragraph(f"• {test}", styles['Normal']))
    story.append(Spacer(1,0.2*inch))
    
    if data.medications:
        story.append(Paragraph("Previously Taken Medicines", heading_style))
        for med in data.medications:
            story.append(Paragraph(f"• {med}", styles['Normal']))
        story.append(Spacer(1,0.2*inch))

    if data.medicines:  # <-- NEW
        story.append(Paragraph("Medicines (OTC Suggestions)", heading_style))
        for med in data.medicines:
            story.append(Paragraph(f"• {med}", styles['Normal']))
        story.append(Spacer(1,0.2*inch))

    story.append(Paragraph("Patient's Health Summary", heading_style))
    story.append(Paragraph(data.doctor_notes or "[To be filled by physician]", styles['Normal']))
    story.append(Spacer(1,0.3*inch))

    disclaimer_style = ParagraphStyle('Disclaimer', parent=styles['Normal'], fontSize=9, textColor=colors.grey, italic=True)
    story.append(Paragraph("Disclaimer: AI-generated pre-diagnosis only. Not medical advice.", disclaimer_style))

    doc.build(story)
    buffer.seek(0)
    return StreamingResponse(
        buffer,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=meditalk_report_{datetime.now().strftime('%Y%m%d_%H%M%S')}.pdf"}
    )

app.include_router(api_router)
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"]
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)
