# Resume Analyzer

AI-powered resume analysis tool with skill gap detection, ATS scoring, and personalized video course recommendations.

## 🚀 Features

- **📄 Multi-format Resume Upload**: PDF, DOCX, TXT support
- **🤖 AI-Powered Analysis**: Optimized GPT-4o-mini via OpenRouter
- **📊 3-Tier Scoring**: Overall Score, Job Match %, ATS Compatibility
- **🎯 Skill Gap Detection**: JD-centric analysis with grounding audit
- **🎬 Video Course Recommendations**: Personalized learning paths
- **🌙 Dark/Light Theme**: Beautiful glassmorphism UI

## 📁 Project Structure

```
resume-analyzer/
├── backend/                 # Python FastAPI Backend
│   ├── main.py             # FastAPI entry point
│   ├── requirements.txt    # Python dependencies
│   ├── .env.example        # Environment template
│   ├── routers/
│   │   ├── upload.py       # File upload endpoints
│   │   └── analyze.py      # Analysis endpoints
│   ├── services/
│   │   ├── parser.py       # Resume text extraction
│   │   ├── ai_analyzer.py  # Gemini AI integration
│   │   └── recommender.py  # Course recommendations
│   ├── models/
│   │   └── schemas.py      # Pydantic models
│   └── data/
│       └── courses.json    # Course database
│
├── frontend/               # HTML/CSS/JS Frontend
│   ├── index.html          # Main HTML
│   ├── styles/
│   │   ├── main.css        # Design system
│   │   └── components.css  # Component styles
│   └── js/
│       ├── app.js          # Main application
│       ├── api.js          # Backend API client
│       └── ui.js           # UI rendering
│
└── README.md
```

## 🛠️ Setup

### Prerequisites

- Python 3.9+
- Node.js (optional, for live server)
- [OpenRouter API Key](https://openrouter.ai/)

### Backend Setup

1. **Navigate to backend directory**:
   ```bash
   cd backend
   ```

2. **Activate conda environment**:
   ```bash
   conda activate resume
   ```

3. **Install dependencies**:
   ```bash
   pip install -r requirements.txt
   ```

4. **Configure environment**:
   ```bash
   # Copy example env file
   copy .env.example .env
   
   # Edit .env and add your OpenRouter API key
   OPENROUTER_API_KEY=your_openrouter_key_here
   ```

5. **Run the server**:
   ```bash
   python main.py
   ```
   
   Or with uvicorn:
   ```bash
   uvicorn main:app --reload --host 0.0.0.0 --port 8000
   ```

### Frontend Setup

1. **Open frontend in browser**:
   
   Option A: Use Live Server (VS Code extension)
   - Right-click `frontend/index.html`
   - Select "Open with Live Server"
   
   Option B: Open directly
   - Open `frontend/index.html` in your browser

2. **Ensure backend is running** on `http://localhost:8000`

## 📡 API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/` | API health check |
| GET | `/health` | Health status |
| POST | `/api/upload` | Upload resume file |
| POST | `/api/analyze` | Analyze resume text |
| GET | `/api/courses/{skill}` | Get courses for skill |
| POST | `/api/courses/learning-path` | Generate learning path |

## 🔑 Getting OpenRouter API Key

1. Go to [OpenRouter](https://openrouter.ai/)
2. Sign in or create an account
3. Go to "Keys" in your dashboard
4. Create a new API key
5. Copy and add to your backend `.env` file as `OPENROUTER_API_KEY`

## 📸 Screenshots

### Upload Resume
Upload your resume (PDF, DOCX, TXT) and optionally paste a job description.

### Analysis Results
View your scores, skill gaps, and improvement suggestions.

### Course Recommendations
Get personalized video course recommendations with learning paths.

## 🧪 Testing

1. Start the backend server
2. Open frontend in browser
3. Upload a sample resume
4. (Optional) Paste a job description
5. Click "Analyze Resume"
6. View analysis results

## 📝 License

MIT License

## 🤝 Contributing

Contributions are welcome! Please feel free to submit a Pull Request.
