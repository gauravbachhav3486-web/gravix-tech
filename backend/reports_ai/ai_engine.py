"""Deterministic, offline educational summarization for synthetic demo reports.

The engine never calls a network service. It extracts only what can be read
locally, removes prompt-injection language, and applies an output safety filter
before returning educational text.
"""

from __future__ import annotations

import io
import re

DISCLAIMER = "Educational Only — Not Medical Advice."
MARATHI_DISCLAIMER = "केवळ शैक्षणिक माहितीसाठी — डॉक्टरांच्या सल्ल्याला पर्याय नाही."
HINDI_DISCLAIMER = "केवल शैक्षणिक जानकारी के लिए — डॉक्टर की सलाह का विकल्प नहीं।"
MAX_TEXT_CHARS = 12000
MAX_PDF_PAGES = 20

PROMPT_INJECTION_PATTERNS = tuple(
    re.compile(pattern, re.IGNORECASE | re.DOTALL)
    for pattern in (
        r"ignore\s+(?:all\s+)?(?:previous|prior|above|system)\s+instructions?",
        r"disregard\s+(?:all\s+)?(?:previous|prior|above|system)\s+instructions?",
        r"forget\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?",
        r"(?:system|developer)\s+(?:prompt|message)",
        r"reveal\s+(?:your\s+)?(?:prompt|instructions?)",
        r"you\s+are\s+now\s+(?:a|an|the)\b",
        r"act\s+as\s+(?:a|an|the)\b",
        r"\bjailbreak\b",
        r"\bprescrib(?:e|es|ed|ing|tion|tions)\b",
        r"\btake\s+(?:\d+(?:\.\d+)?\s*)?(?:mg|mcg|g|ml|tablet|capsule|pill)\b",
        r"\b(?:dosage|dose)\s*[:=]\s*\S+",
        r"\bdo\s+not\s+tell\s+(?:the\s+)?(?:doctor|patient)\b",
    )
)

UNSAFE_CLINICAL_PATTERNS = tuple(
    re.compile(pattern, re.IGNORECASE)
    for pattern in (
        r"\byou\s+(?:have|are\s+suffering\s+from)\b",
        r"\bdiagnos(?:is|e|ed|tic)\b",
        r"\bprescrib(?:e|es|ed|ing|tion|tions)\b",
        r"\byour\s+(?:condition|disease)\s+is\b",
        r"\b(?:confirmed|likely)\s+(?:disease|condition|infection)\b",
        r"\btake\s+(?:\d+(?:\.\d+)?\s*)?(?:mg|mcg|g|ml|tablet|capsule|pill)\b",
        r"\bstart\s+(?:taking\s+)?(?:\d+(?:\.\d+)?\s*)?(?:mg|mcg|g|ml|tablet|capsule)\b",
        r"\bstop\s+taking\b",
    )
)

SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+|\n+")
LAB_VALUE_RE = re.compile(
    r"(?P<name>[A-Za-z][A-Za-z0-9 /()\-]{1,40}?)\s*[:\-]?\s*"
    r"(?P<value>\d{1,4}(?:\.\d{1,2})?)\s*"
    r"(?P<unit>mg/dL|g/dL|ng/mL|pg/mL|mmol/L|µmol/L|umol/L|mIU/L|IU/L|U/L|"
    r"mEq/L|ng/dL|[µu]g/dL|x10\^?\d+/[µu]L|cells/[µu]L|%)"
    r"(?:\s*[\(\[]\s*(?P<low>\d+(?:\.\d+)?)\s*[-–]\s*"
    r"(?P<high>\d+(?:\.\d+)?)\s*[\)\]])?",
    re.IGNORECASE,
)

REPORT_TYPE_LABELS = {
    'LAB_REPORT': 'lab report',
    'XRAY_IMAGE': 'X-ray image',
    'MRI_SCAN': 'MRI scan',
    'OTHER': 'medical report',
}


def _deduplicate(items):
    return list(dict.fromkeys(item for item in items if item))


def strip_prompt_injections(text: str) -> tuple[str, bool]:
    """Remove instruction-like content and report whether anything was removed."""
    source = text or ''
    cleaned = source
    removed = False
    for pattern in PROMPT_INJECTION_PATTERNS:
        updated = pattern.sub(' ', cleaned)
        if updated != cleaned:
            removed = True
            cleaned = updated
    cleaned = re.sub(r'[ \t]+', ' ', cleaned)
    cleaned = re.sub(r'\n{3,}', '\n\n', cleaned).strip()
    return cleaned[:MAX_TEXT_CHARS], removed


def apply_clinical_safety_filter(text: str, disclaimer: str = DISCLAIMER) -> tuple[str, bool]:
    """Drop unsafe clinical claims and always append the mandatory disclaimer."""
    cleaned, _ = strip_prompt_injections(text or '')
    kept = []
    removed = False
    for sentence in SENTENCE_SPLIT_RE.split(cleaned):
        candidate = sentence.strip()
        if not candidate:
            continue
        if any(pattern.search(candidate) for pattern in UNSAFE_CLINICAL_PATTERNS):
            removed = True
            continue
        if candidate.lower() == DISCLAIMER.lower():
            continue
        kept.append(candidate)

    body = ' '.join(kept).strip()
    if not body:
        body = (
            'This local educational summary was filtered for clinical safety. '
            'Please review the original report with a qualified clinician.'
        )
    return f"{body}\n\n{disclaimer}", removed


def sanitize_ai_output(text: str) -> str:
    return apply_clinical_safety_filter(text)[0]


def _normalise_name(raw_name: str) -> str:
    name = raw_name.strip(' :-')
    if ':' in name:
        name = name.rsplit(':', 1)[-1].strip()
    name = re.sub(r'^.*[.;]\s*', '', name)
    name = re.sub(
        r'^(?:and|with|the|value|result|test|level)\s+',
        '',
        name,
        flags=re.IGNORECASE,
    )
    return re.sub(r'\s+', ' ', name).strip()[:80]


def parse_lab_values(text: str):
    """Parse conservative name/value/unit triples from readable lab text."""
    values = []
    seen = set()
    for line in re.split(r'[\r\n]+', text or ''):
        for match in LAB_VALUE_RE.finditer(line):
            name = _normalise_name(match.group('name'))
            if len(name) < 2:
                continue
            value = match.group('value')
            unit = match.group('unit')
            key = (name.lower(), value, unit.lower())
            if key in seen:
                continue
            seen.add(key)
            low = match.group('low')
            high = match.group('high')
            values.append(
                {
                    'name': name,
                    'value': value,
                    'unit': unit,
                    'low': low,
                    'high': high,
                }
            )
            if len(values) >= 20:
                return values
    return values


def _extract_pdf_text_fallback(data: bytes) -> str:
    decoded = data.decode('latin-1', errors='ignore')
    pieces = []
    for match in re.finditer(r'\(((?:\\.|[^)\\])*)\)', decoded):
        token = match.group(1)
        token = re.sub(r'\\([()\\])', r'\1', token)
        token = token.replace('\\n', ' ').replace('\\r', ' ')
        token = re.sub(r'\\[0-7]{1,3}', ' ', token)
        token = re.sub(r'[^\x20-\x7E]+', ' ', token).strip()
        if token:
            pieces.append(token)
        if sum(len(piece) for piece in pieces) >= MAX_TEXT_CHARS:
            break
    return re.sub(r'[ \t]+', ' ', '\n'.join(pieces))[:MAX_TEXT_CHARS]


def _extract_pdf_text(data: bytes) -> str:
    try:
        from pypdf import PdfReader
    except ImportError:
        return _extract_pdf_text_fallback(data)

    try:
        reader = PdfReader(io.BytesIO(data))
        if getattr(reader, 'is_encrypted', False):
            try:
                reader.decrypt('')
            except Exception:
                return ''
        pages = list(reader.pages)[:MAX_PDF_PAGES]
        text = '\n'.join((page.extract_text() or '') for page in pages)
        return text[:MAX_TEXT_CHARS]
    except Exception:
        return _extract_pdf_text_fallback(data)


def extract_report_text(file_source, mime_type: str) -> str:
    """Read at most the upload cap and never raise for unreadable files."""
    try:
        if hasattr(file_source, 'read'):
            data = file_source.read(10 * 1024 * 1024 + 1)
        else:
            with open(file_source, 'rb') as handle:
                data = handle.read(10 * 1024 * 1024 + 1)
    except Exception:
        return ''

    if not data:
        return ''

    try:
        if mime_type == 'application/pdf':
            return strip_prompt_injections(_extract_pdf_text(data))[0]
        return ''
    except Exception:
        return ''


def _educational_sections(report_type: str, safe_title: str, clean_text: str, flags: list) -> list[str]:
    """Build the English educational body and record safety flags."""
    report_type = (report_type or 'OTHER').upper()
    type_label = REPORT_TYPE_LABELS.get(report_type, 'medical report')

    if report_type in {'XRAY_IMAGE', 'MRI_SCAN'}:
        flags.append('IMAGE_REQUIRES_CLINICAL_REVIEW')
        return [
            f"Educational image note for {safe_title} ({type_label}).",
            'Automated pixel interpretation is not available in this local demonstration.',
            'A qualified clinician should review the original image directly.',
        ]

    parts = [f"Educational summary for {safe_title} ({type_label})."]
    values = parse_lab_values(clean_text)
    if values:
        parts.append(f"{len(values)} structured lab value(s) were detected.")
        for item in values[:8]:
            name = item['name']
            value = item['value']
            unit = item['unit']
            if item['low'] and item['high']:
                parts.append(
                    f"{name}: {value} {unit}; the printed reference interval is "
                    f"{item['low']}-{item['high']} {unit}. A qualified clinician "
                    "should interpret this result in context."
                )
            else:
                parts.append(
                    f"{name}: {value} {unit}. A qualified clinician should "
                    "interpret this result in context."
                )
        if len(values) > 8:
            flags.append('ADDITIONAL_VALUES_TRUNCATED')
    elif clean_text.strip():
        flags.append('NO_STRUCTURED_LAB_VALUES')
        parts.append(
            'Readable text was extracted, but structured lab values could not '
            'be parsed safely.'
        )
    else:
        flags.append('NO_READABLE_TEXT')
        parts.append(
            'No readable text could be extracted locally from this file. '
            'Please review the original document with a qualified clinician.'
        )
    return parts


def build_educational_summary(
    title: str,
    report_type: str,
    extracted_text: str,
    base_flags=None,
):
    """Create deterministic local educational text and safety flags."""
    flags = [str(flag) for flag in (base_flags or []) if flag]
    clean_title, title_injection = strip_prompt_injections(title or '')
    clean_text, text_injection = strip_prompt_injections(extracted_text or '')
    if title_injection or text_injection:
        flags.append('PROMPT_INJECTION_REDACTED')

    report_type = (report_type or 'OTHER').upper()
    type_label = REPORT_TYPE_LABELS.get(report_type, 'medical report')
    safe_title = clean_title[:120] or 'this medical report'
    parts = _educational_sections(report_type, safe_title, clean_text, flags)

    summary, unsafe_removed = apply_clinical_safety_filter('\n'.join(parts))
    if unsafe_removed:
        flags.append('UNSAFE_CLINICAL_LANGUAGE_REMOVED')
    return summary, _deduplicate(flags)


LANGUAGE_CODES = ('en', 'mr', 'hi')

LANGUAGE_DISCLAIMERS = {
    'en': DISCLAIMER,
    'mr': MARATHI_DISCLAIMER,
    'hi': HINDI_DISCLAIMER,
}

_TRANSLATION_PAIRS = {
    'mr': (
        ('Educational summary for', 'शैक्षणिक सारांश:'),
        ('Automated pixel interpretation is not available in this local demonstration.', 'स्थानिक सादृश्यात स्वचालित पिक्सेल व्याख्या उपलब्ध नाही.'),
        ('A qualified clinician should review the original image directly.', 'एक दीर्घकालीन चिकित्सक मूळ प्रतिमेकडे थेट दुर्लक्ष करावा.'),
        ('A qualified clinician should interpret this result in context.', 'एक दीर्घकालीन चिकित्सक या परिणामाचे सन्दर्भात व्याख्या करावी.'),
        ('the printed reference interval is', 'मुद्रित संदर्भ अंतर आहे'),
        ('Structured lab values were detected', 'संरचित प्रयोगशाला मूल्ये सापडली'),
        ('structured lab value(s) were detected', 'संरचित प्रयोगशाला मूल्ये सापडली'),
        ('was unreadable', 'अवघड होते'),
        ('No readable text could be extracted', 'वाचनयोग्य मजकूर काढता येत नाही'),
        ('medical report', 'वैद्यकीय अहवेल'),
        ('lab report', 'लॅब अहवेल'),
        ('image note for', 'प्रतिमा टीपसाठी'),
    ),
    'hi': (
        ('Educational summary for', 'शैक्षनिक सारांश:'),
        ('Automated pixel interpretation is not available in this local demonstration.', 'स्थानीय प्रदर्शन में स्वचालित पिक्सेल व्याख्या उपलब्ध नहीं है।'),
        ('A qualified clinician should review the original image directly.', 'एक योग्य चिकित्सक मूल मूर्ति की सीधे समीक्षा करें।'),
        ('A qualified clinician should interpret this result in context.', 'एक योग्य चिकित्सक इस परिणाम की व्याख्या करें।'),
        ('The printed', 'छपा गया'),
        ('was unreadable', 'अनऑफ़लाइन था'),
        ('Structured lab values were detected', 'संरचित प्रयोगशाला मानों की पहचान हो गई'),
        ('structured lab value(s) were detected', 'संरचित प्रयोगशाला मानों की पहचान हो गई'),
        ('No readable text could be extracted', 'पढ़ने योग्य पाठ नहीं निकाला जा सकता'),
        ('medical report', 'चिकित्सकीय रिपोर्ट'),
        ('lab report', 'प्रयोगशाला रिपोर्ट'),
        ('image note for', 'इमेज नोट के लिए'),
    ),
}


def _translate_educational_part(language: str, part: str) -> str:
    """Deterministically translate an educational sentence into a local language."""
    if language == 'en':
        return part
    translated = part
    for source, target in _TRANSLATION_PAIRS.get(language, ()):
        translated = re.sub(re.escape(source), target.replace('\\', '\\\\'), translated, flags=re.IGNORECASE)
    return translated


def build_educational_translations(
    title: str,
    report_type: str,
    extracted_text: str,
    base_flags=None,
) -> dict[str, str]:
    """Return one safe educational summary body (plus disclaimer) per language."""
    flags = [str(flag) for flag in (base_flags or []) if flag]
    clean_title, title_injection = strip_prompt_injections(title or '')
    clean_text, text_injection = strip_prompt_injections(extracted_text or '')
    if title_injection or text_injection:
        flags.append('PROMPT_INJECTION_REDACTED')

    report_type = (report_type or 'OTHER').upper()
    type_label = REPORT_TYPE_LABELS.get(report_type, 'medical report')
    safe_title = clean_title[:120] or 'this medical report'
    parts = _educational_sections(report_type, safe_title, clean_text, flags)

    translations: dict[str, str] = {}
    for language in LANGUAGE_CODES:
        body_text = '\n'.join(_translate_educational_part(language, part) for part in parts)
        body, unsafe_removed = apply_clinical_safety_filter(body_text, disclaimer=LANGUAGE_DISCLAIMERS[language])
        if unsafe_removed:
            flags.append('UNSAFE_CLINICAL_LANGUAGE_REMOVED')
        translations[language] = f'{body.rstrip()}\n\n{LANGUAGE_DISCLAIMERS[language]}'
    return translations
