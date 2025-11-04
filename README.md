# Meditalk AI

A full-stack AI-powered medical conversation and pre-diagnosis system.  
This project uses **FastAPI** for the backend, **React** for the frontend, and **MongoDB** for data storage. It integrates with **Gemini API** (Emergent) for AI-driven conversation summarization and analysis.

---

## **Features**

- Conversational AI for patient interactions
- Symptom extraction, possible condition detection, and suggested medical tests
- MongoDB-based persistent storage
- Clean separation of frontend and backend
- Real-time summary generation using Gemini API
- Easy developer setup with venv and Node.js

---

## **Tech Stack**

- **Backend:** FastAPI, Python 3.11+, Uvicorn
- **Frontend:** React, Node.js, npm
- **Database:** MongoDB
- **AI:** Gemini / Emergent API

---

## **Prerequisites**

- Python 3.11+  
- Node.js 20+  
- npm 9+  
- MongoDB installed and running locally  
- Gemini / Emergent API key  

---

## **Setup Instructions**

### **1. Clone the repository**
```bash
git clone <your-repo-url>
cd <repo-folder>
```

---

### **2. Setup Python Backend**
```bash
cd backend
python -m venv venv
# Windows
.\venv\Scripts\activate
# Linux / macOS
source venv/bin/activate

pip install --upgrade pip
pip install -r requirements.txt
```

---

### **3. Setup Frontend**
```bash
cd frontend
npm install
```

---

### **4. Configure MongoDB**

1. Create data folder (if MongoDB not installed as service):
```powershell
mkdir C:\data\db
```

2. Start MongoDB
- **As a Windows service**:
```powershell
net start MongoDB
```
- **Manually**:
```powershell
mongod --dbpath "C:\data\db"
```

3. Create database (optional, MongoDB will auto-create if missing):
```bash
mongo
use meditalk_ai
```

---

### **5. Setup Environment Variables**

Create a `.env` file in the `backend` folder:

```env
# MongoDB
MONGO_URL=mongodb://localhost:27017
DB_NAME=meditalk_ai

# CORS
CORS_ORIGINS=*

# API Key for Gemini / Emergent
GEMINI_API_KEY=<your-gemini-key>

# Optional: select model
GEMINI_MODEL=gemini-2.0-flash
```

---

### **6. Run Backend**
```bash
cd backend
.\venv\Scripts\activate
uvicorn server:app --reload --host 0.0.0.0 --port 8000
```
- Visit `http://localhost:8000/docs` to explore the FastAPI Swagger UI.

---

### **7. Run Frontend**
```bash
cd frontend
npm start
```
- Visit `http://localhost:3000` to access the frontend.

---

### **8. Verify Setup**

- Check MongoDB collections:
```bash
mongo
use meditalk_ai
show collections
```
- Test inserting and retrieving sample data.

---

## **Notes**

- Make sure MongoDB is running before starting the backend.
- Gemini API key is required to use AI conversation features.
- CORS can be restricted to your frontend URL in production.
- For production deployment, consider using **Docker** or a cloud-hosted MongoDB instance.

---

## **Troubleshooting**

- **MongoDB not starting:** Ensure `C:\data\db` exists and permissions are correct.
- **Backend errors:** Check `.env` variables and installed Python packages.
- **Frontend not loading:** Verify Node.js and npm versions and run `npm install` again.

---

## **License**

MIT License