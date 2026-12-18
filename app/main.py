import logging

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from . import analyzer, config, extractors, search, translator
from .schemas import AnalysisResponse, InputType

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("fakenews")

app = FastAPI(title="AI Fake News Detector", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "llm_configured": bool(config.ANTHROPIC_API_KEY),
        "search_provider": "tavily" if config.TAVILY_API_KEY else "duckduckgo",
    }


@app.post("/api/analyze", response_model=AnalysisResponse)
async def analyze(
    input_type: InputType = Form(...),          # value from the frontend drop-down
    text: str | None = Form(None),              # when input_type == "text"
    url: str | None = Form(None),               # when input_type == "url"
    file: UploadFile | None = File(None),       # when input_type == "pdf" or "image"
):
    if not config.ANTHROPIC_API_KEY:
        raise HTTPException(500, "Server is missing ANTHROPIC_API_KEY.")

    # 1. Input -> plain text
    original = await extractors.extract(input_type, text, url, file)

    # 2. Translate to English if needed
    english, lang, was_translated = await translator.to_english(original)

    # 3. Pull out checkable claims + search queries
    try:
        extracted = await analyzer.extract_claims(english)
    except Exception:
        log.exception("claim extraction failed")
        raise HTTPException(502, "The AI service failed while reading the news. Try again.")

    # 4. Search the web, tag each result with a trust tier
    results = await search.search_web(extracted["search_queries"])

    # 5. Judge claims against the evidence
    try:
        evaluation = await analyzer.evaluate(english, extracted["claims"], results)
    except Exception:
        log.exception("evaluation failed")
        raise HTTPException(502, "The AI service failed while evaluating the news. Try again.")

    # 6. Truth meter + trust-grouped sources
    built = analyzer.build_result(evaluation, results)

    return AnalysisResponse(
        input_type=input_type,
        detected_language=lang,
        was_translated=was_translated,
        original_text_preview=original[:600],
        english_text_preview=english[:600],
        summary=extracted["summary"],
        search_queries=extracted["search_queries"],
        **built,
    )
