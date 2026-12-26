"""Import officially registered medicines from a CDSCO / Data.gov.in CSV."""

from __future__ import annotations

import csv
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from consultations.models import MedicineCatalog


FORM_ALIASES = {
    'TABLET': 'TABLET',
    'TABLETS': 'TABLET',
    'TAB': 'TABLET',
    'SYRUP': 'SYRUP',
    'SYRUPS': 'SYRUP',
    'SUSPENSION': 'SUSPENSION',
    'ORAL SUSPENSION': 'SUSPENSION',
    'DROPS': 'DROPS',
    'ORAL DROPS': 'DROPS',
    'CAPSULE': 'CAPSULE',
    'CAPSULES': 'CAPSULE',
    'CAP': 'CAPSULE',
    'INJECTION': 'INJECTION',
    'INJECTABLE': 'INJECTION',
    'OINTMENT': 'OINTMENT',
    'CREAM': 'OINTMENT',
    'GEL': 'OINTMENT',
    'INHALER': 'INHALER',
}

SYSTEM_ALIASES = {
    'ALLOPATHY': 'ALLOPATHY',
    'ALLopathic': 'ALLOPATHY',
    'AYURVEDA': 'AYURVEDA',
    'AYUSH': 'AYURVEDA',
    'HOMEOPATHY': 'HOMEOPATHY',
    'DENTAL': 'DENTAL',
}


def _lookup(row, *names, default=''):
    normalized = {str(key or '').strip().lower(): value for key, value in row.items()}
    for name in names:
        value = normalized.get(name.strip().lower())
        if value is not None and str(value).strip():
            return str(value).strip()
    return default


def _normalize_form(value):
    return FORM_ALIASES.get(str(value or '').strip().upper(), 'TABLET')


def _normalize_system(value):
    return SYSTEM_ALIASES.get(str(value or '').strip().upper(), 'ALLOPATHY')


def _bool(value, default=False):
    text = str(value if value is not None else '').strip().lower()
    if not text:
        return default
    return text in {'1', 'true', 'yes', 'y'}


class Command(BaseCommand):
    help = 'Import registered medicines from an official CDSCO / Data.gov.in CSV'

    def add_arguments(self, parser):
        parser.add_argument('--file', required=True, help='Path to the CSV file')

    def handle(self, *args, **options):
        path = Path(options['file'])
        if not path.is_file():
            raise CommandError(f'CSV file not found: {path}')

        imported = 0
        skipped = 0
        with path.open('r', encoding='utf-8-sig', newline='') as handle:
            for line_number, row in enumerate(csv.DictReader(handle), start=2):
                brand_name = _lookup(row, 'brand_name', 'BRAND NAME', 'product_name', 'PRODUCT NAME')
                generic_salt = _lookup(row, 'generic_salt', 'GENERIC SALT', 'generic_name', 'GENERIC NAME', 'composition')
                if not brand_name or not generic_salt:
                    skipped += 1
                    continue
                if not _bool(_lookup(row, 'is_registered', 'REGISTERED'), default=True):
                    skipped += 1
                    continue

                strength = _lookup(row, 'strength', 'STRENGTH', 'default_strength')
                medical_system = _normalize_system(_lookup(row, 'system', 'medical_system', 'MEDICAL SYSTEM'))
                dosage_form = _normalize_form(_lookup(row, 'dosage_form', 'DOSAGE FORM', 'form'))
                authority = _lookup(
                    row,
                    'regulatory_authority',
                    'REGULATORY AUTHORITY',
                    'AUTHORITY',
                    default='AYUSH Govt' if medical_system != 'ALLOPATHY' else 'CDSCO India',
                )
                MedicineCatalog.objects.update_or_create(
                    brand_name=brand_name,
                    default_strength=strength,
                    medical_system=medical_system,
                    defaults={
                        'generic_salt': generic_salt,
                        'dosage_form': dosage_form,
                        'default_dosage': _lookup(row, 'default_dosage', 'DOSAGE'),
                        'default_duration': _lookup(row, 'default_duration', 'DURATION'),
                        'default_instructions': _lookup(row, 'default_instructions', 'INSTRUCTIONS'),
                        'regulatory_authority': authority,
                        'registration_code': _lookup(row, 'registration_code', 'REGISTRATION CODE', 'APPROVAL NO'),
                        'is_registered': True,
                        'is_schedule_x': _bool(_lookup(row, 'is_schedule_x', 'SCHEDULE X')),
                        'is_pediatric_friendly': _bool(_lookup(row, 'is_pediatric_friendly', 'PEDIATRIC')),
                        'is_active': True,
                    },
                )
                imported += 1

        self.stdout.write(
            self.style.SUCCESS(
                f'Imported {imported} registered medicines from {path} ({skipped} skipped).'
            )
        )
