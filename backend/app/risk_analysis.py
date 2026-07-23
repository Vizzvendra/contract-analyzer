"""
Phase 5: Risk / unusual-clause detection.

Reuses the structured-JSON-extraction pattern from the receipt splitter:
ask the model to return ONLY a JSON object matching a fixed shape, then
validate that JSON with Pydantic BEFORE any of it touches the database
or the frontend. If the model's output doesn't match the shape, we find
out immediately with a clear error instead of silently saving garbage.
"""

import json
from typing import List, Literal

from pydantic import BaseModel, ValidationError


class RiskFlag(BaseModel):
    """One flagged clause, as the model returns it."""

    clause_text: str
    category: str
    risk_level: Literal["high", "medium", "low"]
    explanation: str


class RiskAnalysisResult(BaseModel):
    """The full shape we require the model's JSON response to match."""

    risks: List[RiskFlag]


def build_risk_prompt() -> str:
    return (
        "You are a legal document assistant that identifies risky or "
        "unusual clauses in a contract for someone WITHOUT a legal "
        "background. Read the contract text and find clauses that are "
        "unusual, one-sided, or could cost the signer money, rights, or "
        "flexibility - things like auto-renewal terms, broad liability "
        "or indemnification, harsh penalties or fees, one-sided "
        "termination rights, vague obligations, unusual payment terms, "
        "or arbitration clauses that waive legal rights.\n\n"
        "Return ONLY valid JSON - no markdown code fences, no preamble, "
        "no explanation outside the JSON - matching exactly this shape:\n\n"
        "{\n"
        '  "risks": [\n'
        "    {\n"
        '      "clause_text": "<short quote or paraphrase of the clause, under 40 words>",\n'
        '      "category": "<short category, e.g. Auto-Renewal, Liability, Termination, Payment, Arbitration>",\n'
        '      "risk_level": "<high|medium|low>",\n'
        '      "explanation": "<plain-English, 1-2 sentences, why this matters for the signer>"\n'
        "    }\n"
        "  ]\n"
        "}\n\n"
        'If the contract has no unusual risky clauses, return {"risks": []}. '
        "Do not invent risks that aren't actually present in the text."
    )


def analyze_risks(groq_client, contract_text: str) -> List[RiskFlag]:
    """
    Sends contract text to the LLM and returns a validated list of
    RiskFlag objects. Raises ValueError if the model's response can't be
    parsed as JSON or doesn't match the expected shape - the caller
    decides how to surface that (we turn it into a 502 in main.py).
    """
    completion = groq_client.chat.completions.create(
        model="openai/gpt-oss-120b",
        messages=[
            {"role": "system", "content": build_risk_prompt()},
            {"role": "user", "content": contract_text},
        ],
        response_format={"type": "json_object"},
    )

    raw_content = completion.choices[0].message.content

    try:
        parsed = json.loads(raw_content)
        result = RiskAnalysisResult(**parsed)
    except (json.JSONDecodeError, ValidationError, TypeError) as error:
        raise ValueError(f"Model returned unexpected JSON shape: {error}")

    return result.risks