"""
OCR fallback for scanned contracts, using a VISION-capable LLM instead of
a traditional OCR engine (like Tesseract).

WHY A VISION MODEL INSTEAD OF TRADITIONAL OCR:
A scanned contract saved as PDF has no text layer at all - pypdf's
extract_text() correctly returns nothing, because there IS no text to
extract, just a picture of a page. Classic OCR tools (Tesseract) work,
but need a separate system-level program installed alongside Python,
which complicates deployment. A vision-capable LLM reads the page image
directly and transcribes it - the same underlying idea used for the
receipt-splitter project's photo parsing, applied here to a full document
instead of a single photo.
"""

import base64
import io

import fitz  # PyMuPDF - renders PDF pages as images, no external binary needed

# A safety cap: OCR-ing a huge document means one vision-model call PER
# PAGE, which costs real time and (on a paid plan) real money. This limit
# keeps a single upload from silently turning into 200 sequential API
# calls. Documents beyond this are still processed - just only the first
# MAX_OCR_PAGES pages.
MAX_OCR_PAGES = 15

# Higher DPI = clearer image = better transcription, but a bigger image to
# send. 150 is a practical middle ground for typical printed contract text.
RENDER_DPI = 150


def render_pdf_pages_as_images(file_bytes: bytes) -> tuple[list[bytes], bool]:
    """
    Converts each page of a PDF into a PNG image (as raw bytes), so a
    vision model can "look at" the page the same way a person would.

    Returns (images, was_page_limited) - was_page_limited is True when
    the document had MORE pages than MAX_OCR_PAGES, meaning only the
    first MAX_OCR_PAGES were actually processed. The caller uses this to
    tell the user their document was only partially OCR'd, the same way
    was_truncated already reports partial coverage for very long
    text-based contracts.
    """
    pdf_document = fitz.open(stream=file_bytes, filetype="pdf")

    total_pages = len(pdf_document)
    page_count = min(total_pages, MAX_OCR_PAGES)
    was_page_limited = total_pages > MAX_OCR_PAGES

    page_images = []
    for page_index in range(page_count):
        page = pdf_document[page_index]
        pixmap = page.get_pixmap(dpi=RENDER_DPI)
        page_images.append(pixmap.tobytes("png"))

    pdf_document.close()
    return page_images, was_page_limited


def build_ocr_prompt() -> str:
    return (
        "Transcribe ALL text visible in this image exactly as it appears. "
        "Preserve paragraph breaks where they visually appear. Do not "
        "summarize, explain, or comment - return ONLY the transcribed "
        "text. If the image contains no readable text, return an empty "
        "response."
    )


def transcribe_page_image(groq_client, image_bytes: bytes) -> str:
    """
    Sends ONE page image to Groq's vision model and returns its plain-text
    transcription. Same mechanism as the receipt splitter: the image is
    base64-encoded into a data URL, since it's not hosted anywhere with
    its own public address.
    """
    encoded_image = base64.b64encode(image_bytes).decode("utf-8")
    data_url = f"data:image/png;base64,{encoded_image}"

    completion = groq_client.chat.completions.create(
        # meta-llama/llama-4-maverick-17b-128e-instruct (used here
        # previously) was deprecated by Groq - qwen/qwen3.6-27b is their
        # current vision-capable model as of this writing. Model
        # deprecations happen periodically on every provider; if this
        # starts failing with a "model not found" error again in the
        # future, check https://console.groq.com/docs/deprecations for
        # the current recommended replacement.
        model="qwen/qwen3.6-27b",
        # This model has a "thinking" mode that, left on, can prepend
        # visible reasoning text before its actual answer - exactly what
        # we don't want mixed into a plain transcription. reasoning_effort
        # is Qwen-specific and disables thinking mode when set to "none".
        #
        # It's passed via extra_body rather than as a normal keyword
        # argument because the pinned groq SDK version (0.11.0) predates
        # this parameter being added to the client's typed method
        # signature - the SDK would reject it outright as an unexpected
        # keyword argument. extra_body is the standard escape hatch these
        # generated API clients provide: anything inside it gets merged
        # straight into the raw request JSON, bypassing the client's
        # Python-level parameter validation entirely. This lets us use a
        # newer API feature without needing to upgrade the SDK package.
        extra_body={"reasoning_effort": "none"},
        messages=[
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": build_ocr_prompt()},
                    {"type": "image_url", "image_url": {"url": data_url}},
                ],
            },
        ],
    )
    return completion.choices[0].message.content or ""


def ocr_pdf(groq_client, file_bytes: bytes) -> tuple[str, bool]:
    """
    Full OCR fallback pipeline: render every page as an image, transcribe
    each one with the vision model, and stitch the results back together
    with page markers - producing plain text that can flow through the
    EXACT SAME downstream pipeline (summarization, chunking, embedding)
    as text extracted directly from a normal PDF's text layer.

    Returns (full_text, was_page_limited).
    """
    page_images, was_page_limited = render_pdf_pages_as_images(file_bytes)

    transcribed_pages = []
    for page_number, image_bytes in enumerate(page_images, start=1):
        page_text = transcribe_page_image(groq_client, image_bytes)
        transcribed_pages.append(f"--- Page {page_number} ---\n{page_text}")

    full_text = "\n\n".join(transcribed_pages)
    return full_text, was_page_limited