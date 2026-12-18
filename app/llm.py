import base64
import json
import re
from google import genai
from google.genai import types

from . import config

_client: genai.Client | None = None


def client() -> genai.Client:
    global _client
    if _client is None:
        if not config.GEMINI_API_KEY:
            raise RuntimeError("GEMINI_API_KEY is not set")
        _client = genai.Client(api_key=config.GEMINI_API_KEY)
    return _client


def parse_json(raw: str) -> dict:
    """Parse a JSON object out of a model reply, tolerating code fences."""
    raw = raw.strip()
    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.MULTILINE).strip()
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", raw, re.DOTALL)
        if not match:
            raise
        return json.loads(match.group(0))


def _convert_content(content):
    """Convert string or Anthropic-style content blocks into Gemini parts."""
    if isinstance(content, str):
        return content

    parts = []
    for block in content:
        btype = block.get("type")
        if btype == "text":
            parts.append(block["text"])
        elif btype == "image":
            source = block["source"]
            raw_bytes = base64.b64decode(source["data"])
            parts.append(
                types.Part.from_bytes(
                    data=raw_bytes,
                    mime_type=source["media_type"],
                )
            )
    return parts


async def ask(system: str, content, max_tokens: int = 2000) -> str:
    """`content` is a string or a list of content blocks (for images)."""
    gemini_contents = _convert_content(content)
    resp = await client().aio.models.generate_content(
        model=config.GEMINI_MODEL,
        contents=gemini_contents,
        config=types.GenerateContentConfig(
            system_instruction=system,
            max_output_tokens=max_tokens,
        ),
    )
    return resp.text or ""

async def ask_json(system: str, content, max_tokens: int = 2000) -> dict:
    """Call `ask` and parse the reply as a JSON object."""
    raw = await ask(system, content, max_tokens=max_tokens)
    return parse_json(raw)