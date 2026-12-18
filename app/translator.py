import asyncio

from deep_translator import GoogleTranslator
from langdetect import DetectorFactory, detect

DetectorFactory.seed = 0  # deterministic detection

CHUNK = 4500  # GoogleTranslator limit is 5000 chars per request


def detect_language(text: str) -> str:
    try:
        return detect(text[:2000])
    except Exception:
        return "unknown"


def _split(text: str) -> list[str]:
    chunks, current = [], ""
    for para in text.split("\n"):
        if len(current) + len(para) + 1 > CHUNK:
            if current:
                chunks.append(current)
            # A single paragraph can itself exceed the limit
            while len(para) > CHUNK:
                chunks.append(para[:CHUNK])
                para = para[CHUNK:]
            current = para
        else:
            current = f"{current}\n{para}" if current else para
    if current:
        chunks.append(current)
    return chunks


def _translate_sync(text: str, source: str) -> str:
    translator = GoogleTranslator(source=source or "auto", target="en")
    return "\n".join(translator.translate(c) or "" for c in _split(text))


async def to_english(text: str) -> tuple[str, str, bool]:
    """Returns (english_text, detected_language, was_translated)."""
    lang = detect_language(text)
    if lang in ("en", "unknown"):
        return text, lang, False
    try:
        translated = await asyncio.to_thread(_translate_sync, text, "auto")
        return translated, lang, True
    except Exception:
        # If translation fails, fall back to the original; Claude can read
        # most languages, so analysis can still proceed.
        return text, lang, False
