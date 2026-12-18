from typing import Literal, Optional

from pydantic import BaseModel

InputType = Literal["text", "url", "pdf", "image"]
TrustTier = Literal["most_trusted", "moderately_trusted", "least_trusted", "unrated"]
Stance = Literal["supports", "contradicts", "neutral"]


class SourceItem(BaseModel):
    title: str
    url: str
    domain: str
    snippet: str
    trust_tier: TrustTier
    stance: Stance = "neutral"


class SourcesByTrust(BaseModel):
    most_trusted: list[SourceItem] = []
    moderately_trusted: list[SourceItem] = []
    least_trusted: list[SourceItem] = []
    unrated: list[SourceItem] = []


class ClaimResult(BaseModel):
    claim: str
    status: Literal["supported", "contradicted", "unverified"]
    evidence_urls: list[str] = []


class AnalysisResponse(BaseModel):
    input_type: InputType
    detected_language: str
    was_translated: bool
    original_text_preview: str
    english_text_preview: str
    summary: str
    claims: list[ClaimResult]
    # Truth meter: 0 = definitely fake, 100 = definitely true
    truth_score: int
    label: Literal["Likely True", "Mixed / Unclear", "Likely Fake"]
    verdict: str
    confidence: Literal["low", "medium", "high"]
    reasoning: str
    red_flags: list[str]
    sources: SourcesByTrust
    search_queries: list[str]
    disclaimer: str = (
        "Automated analysis can be wrong. Verify important claims with the listed sources."
    )


class ErrorResponse(BaseModel):
    detail: str
    code: Optional[str] = None
