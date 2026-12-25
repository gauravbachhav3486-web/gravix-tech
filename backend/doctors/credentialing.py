"""Private doctor certificate validation, fingerprinting, and watermarking."""

from __future__ import annotations

import hashlib
import io
import uuid
from dataclasses import dataclass

from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from reports_ai.services import (
    JPEG_MIME,
    PDF_MIME,
    PNG_MIME,
    UploadValidationError,
    validate_and_sanitize_upload,
)

MAX_CERTIFICATE_BYTES = 10 * 1024 * 1024
ALLOWED_CERTIFICATE_MIMES = {PDF_MIME, JPEG_MIME, PNG_MIME}
WATERMARK_PREFIX = 'VERIFICATION COPY ONLY'


@dataclass(frozen=True)
class ProcessedCertificate:
    content: bytes
    mime_type: str
    extension: str
    stored_name: str
    original_name: str
    sha256: str

    @property
    def size(self) -> int:
        return len(self.content)


def certificate_watermark_text() -> str:
    return (
        f'{WATERMARK_PREFIX} • GRAVIX TECH • '
        f'{timezone.localdate().isoformat()}'
    )


def _load_font(size: int):
    from PIL import ImageFont

    for font_name in ('arial.ttf', 'DejaVuSans.ttf'):
        try:
            return ImageFont.truetype(font_name, size=size)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def _watermark_image(content: bytes, mime_type: str) -> bytes:
    from PIL import Image, ImageDraw

    try:
        with Image.open(io.BytesIO(content)) as source:
            source.load()
            base = source.convert('RGBA')
    except Exception as exc:
        raise UploadValidationError(
            'Certificate image could not be decoded for watermarking'
        ) from exc

    width, height = base.size
    overlay = Image.new('RGBA', base.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    font = _load_font(max(18, min(width, height) // 28))
    watermark = certificate_watermark_text()
    step_x = max(260, int(min(width, height) * 0.9))
    step_y = max(110, int(min(width, height) * 0.28))
    for y in range(-height, height * 2, step_y):
        for x in range(-width, width * 2, step_x):
            draw.text((x, y), watermark, font=font, fill=(120, 20, 20, 115))
    overlay = overlay.rotate(
        28,
        resample=Image.Resampling.BICUBIC,
        expand=False,
    )
    watermarked = Image.alpha_composite(base, overlay)

    output = io.BytesIO()
    if mime_type == JPEG_MIME:
        watermarked.convert('RGB').save(
            output,
            format='JPEG',
            quality=90,
            optimize=True,
        )
    else:
        watermarked.save(output, format='PNG', optimize=True)
    return output.getvalue()


def _watermark_pdf(content: bytes) -> bytes:
    try:
        import pymupdf
    except ImportError:
        try:
            import fitz as pymupdf
        except ImportError as exc:
            raise UploadValidationError(
                'PDF certificate watermarking is not available'
            ) from exc

    try:
        document = pymupdf.open(stream=content, filetype='pdf')
    except Exception as exc:
        raise UploadValidationError('Certificate PDF could not be opened') from exc

    if document.is_encrypted or document.page_count == 0:
        document.close()
        raise UploadValidationError('Password-protected or empty PDFs are not accepted')

    watermark = certificate_watermark_text()
    try:
        for page in document:
            rect = page.rect
            font_size = max(10, min(rect.width, rect.height) / 32)
            for vertical_position in (0.32, 0.62):
                pivot = pymupdf.Point(
                    rect.x0 + rect.width * 0.34,
                    rect.y0 + rect.height * vertical_position,
                )
                matrix = pymupdf.Matrix(1, 0, 0, 1, 0, 0).prerotate(28)
                page.insert_text(
                    pivot,
                    watermark,
                    fontsize=font_size,
                    fontname='helv',
                    color=(0.72, 0.12, 0.12),
                    fill_opacity=0.32,
                    morph=(pivot, matrix),
                    overlay=True,
                )
        return document.tobytes(garbage=3, deflate=True)
    finally:
        document.close()


def process_certificate_upload(uploaded_file) -> ProcessedCertificate:
    if uploaded_file is None:
        raise UploadValidationError('A certificate file is required')

    declared_size = getattr(uploaded_file, 'size', None)
    if declared_size is not None and declared_size > MAX_CERTIFICATE_BYTES:
        raise UploadValidationError('Certificate files must be 10 MB or smaller')

    try:
        uploaded_file.seek(0)
    except Exception:
        pass
    try:
        raw = uploaded_file.read(MAX_CERTIFICATE_BYTES + 1)
    except Exception as exc:
        raise UploadValidationError('The certificate could not be read') from exc
    if not raw:
        raise UploadValidationError('Empty files are not allowed')
    if len(raw) > MAX_CERTIFICATE_BYTES:
        raise UploadValidationError('Certificate files must be 10 MB or smaller')

    sha256 = hashlib.sha256(raw).hexdigest()
    original_name = str(getattr(uploaded_file, 'name', 'certificate'))[:255]
    sanitized = validate_and_sanitize_upload(
        SimpleUploadedFile(original_name or 'certificate', raw)
    )
    if sanitized.mime_type not in ALLOWED_CERTIFICATE_MIMES:
        raise UploadValidationError(
            'Only genuine PDF, JPEG, or PNG certificates are accepted'
        )

    if sanitized.mime_type == PDF_MIME:
        content = _watermark_pdf(sanitized.content)
    else:
        content = _watermark_image(sanitized.content, sanitized.mime_type)

    return ProcessedCertificate(
        content=content,
        mime_type=sanitized.mime_type,
        extension=sanitized.extension,
        stored_name=f'doctor-certificate-{uuid.uuid4().hex}{sanitized.extension}',
        original_name=original_name or f'certificate{sanitized.extension}',
        sha256=sha256,
    )
