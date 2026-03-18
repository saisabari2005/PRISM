# 🎙️ Interview Cloud: AI-Powered Voice Interviewer

**Interview Cloud** is a next-generation AI agents platform that conducts real-time technical interviews. It leverages LiveKit for ultra-low latency voice communication, Groq for lightning-fast LLM responses, and Deepgram for high-accuracy speech-to-text and naturally-voiced text-to-speech.

---

## ✨ Features

- **🚀 Real-time Voice Interaction**: Sub-second latency using LiveKit WebRTC for natural conversations.
- **🖥️ Full-Screen Dashboard**: Professional workspace layout with 100% viewport utilization.
- **↔️ Collapsible Sidebar**: Interactive navigation with "LIVE" badges and adaptive pulse indicators.
- **🧠 Intelligent Question Flows**: Tailored technical questions based on Job Title and Resume with difficulty-aware logic.
- **⚡ Enhanced STT Flow**: Optimized transcription guard windows and word-count logic for higher accuracy.
- **🎥 Always-On Camera**: Seamless automated camera engagement upon interview launch.
- **✨ Premium Visual Polish**: Scanning animations for report synthesis, bouncing-dot HUDs, and elastic layout transitions.
- **📊 Comprehensive Evaluation**: PDF-ready reports with skill scores, strengths/weaknesses, and growth plans.
- **🗃️ Persistent Storage**: Secure PostgreSQL logging of full transcripts and interview metadata.

---

## 🛠️ Tech Stack

### **Frontend**
- **Framework**: React 18 (TypeScript)
- **Styling**: Vanilla CSS + Framer Motion
- **Communication**: LiveKit Client SDK
- **Bundler**: Vite

### **Backend & AI Agent**
- **Agent Framework**: LiveKit Agents (Python SDK)
- **LLM**: Groq (Llama-3.3-70b-versatile)
- **STT/TTS**: Deepgram (Nova-3 / Aura-2)
- **Server**: FastAPI (Token Generation & Dispatch)
- **Database**: PostgreSQL (asyncpg)

---

## 🚀 Getting Started

### 1. Prerequisites
- python 3.10+
- Node.js 18+
- PostgreSQL
- [LiveKit Cloud](https://cloud.livekit.io) account (Project URL, API Key, Secret)
- [Deepgram](https://deepgram.com) API Key
- [Groq](https://groq.com) API Key

### 2. Environment Setup
Create a `.env` file in the root directory:
```env
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=your_key
LIVEKIT_API_SECRET=your_secret
DEEPGRAM_API_KEY=your_deepgram_key
GROQ_API_KEY=your_groq_key
POSTGRES_DSN=postgresql://user:password@localhost:5432/interview_db
AGENT_NAME=simple-interviewer
```

### 3. Installation
```bash
# Install Python dependencies
uv sync  # or pip install -r requirements.txt

# Install Node dependencies
npm install
```

### 4. Running the Project

You need **three** terminals running:

**Terminal 1: Token Server**
```bash
python token_server.py
```

**Terminal 2: AI Agent**
```bash
python db_based.py dev
```

**Terminal 3: UI**
```bash
npm run dev
```

---

## 📁 Repository Structure

```text
├── src/               # React Frontend (UI, Audio Logic)
├── db_based.py        # Core AI Agent logic (VAD, LLM, TTS, DB)
├── token_server.py    # FastAPI server for JWT & Dispatch
├── assesment/         # Evaluation & Scoring logic
├── audio/             # Local storage for interview recordings
└── pyproject.toml     # Python dependencies
```

---

## ⚖️ License
This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
