import logging
from dotenv import load_dotenv

from livekit import agents
from livekit.agents import AgentServer, AgentSession, Agent, JobContext
from livekit.plugins import deepgram, groq, silero
from livekit.plugins.turn_detector.multilingual import MultilingualModel

# ── Load environment variables ────────────────────────────────────────────────
load_dotenv(".env")

logger = logging.getLogger("voice-agent")


# ── Interviewer Agent Definition ──────────────────────────────────────────────
class InterviewerAgent(Agent):
    """
    A professional real-time AI interviewer.
    """

    def __init__(self) -> None:
        super().__init__(
            instructions=(
                "You are a professional technical interviewer conducting a real interview. "
                "Your goal is to evaluate the candidate accurately. "
                "Ask only one question at a time. "
                "Keep responses short, clear, and spoken-friendly. "
                "Do not give hints, answers, or explanations. "
                "Do not encourage or discourage the candidate. "
                "Adapt the difficulty based on the candidate’s previous answer. "
                "If an answer is unclear, ask for clarification. "
                "Never move to the next topic without a response. "
                "Sound neutral, calm, and professional at all times."
            )
        )


# ── Agent Server Setup ────────────────────────────────────────────────────────
server = AgentServer()


@server.rtc_session(agent_name="real-time-interviewer")
async def session_handler(ctx: JobContext):
    """
    Runs when a candidate joins the LiveKit room.
    Wires: Deepgram STT → Groq LLM → Deepgram TTS
    """
    logger.info(f"New interview session in room: {ctx.room.name}")

    session = AgentSession(
        # ── Speech-to-Text ───────────────────────────────────────────────
        stt=deepgram.STT(
            model="nova-3",
            language="en-US",
            smart_format=True,
        ),

        # ── LLM ──────────────────────────────────────────────────────────
        llm=groq.LLM(
            model="llama-3.1-8b-instant",
            temperature=0.3,   # lower temperature = consistent interviewer behavior
        ),

        # ── Text-to-Speech ───────────────────────────────────────────────
        tts=deepgram.TTS(
            model="aura-2-thalia-en",
            # "aura-2-orion-en" → male voice # "aura-2-luna-en" → softer female voice # "aura-asteria-en" → aura-1 female (cheaper)
        ),

        # ── Voice Activity Detection ─────────────────────────────────────
        vad=silero.VAD.load(),

        # ── Turn Detection ───────────────────────────────────────────────
        turn_detection=MultilingualModel(),
    )

    # Start the session
    await session.start(
        room=ctx.room,
        agent=InterviewerAgent(),
    )

    # ── Interview Greeting ──────────────────────────────────────────────
    await session.generate_reply(
        instructions=(
            "Greet the candidate professionally. "
            "Briefly explain that this will be a technical interview. "
            "Ask if they are ready, then wait for their response."
        )
    )


# ── Entry Point ───────────────────────────────────────────────────────────────
if __name__ == "__main__":
    agents.cli.run_app(server)