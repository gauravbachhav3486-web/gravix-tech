"""Bulk import public clinics and hospitals into PublicClinicDirectory."""

from __future__ import annotations

import csv
import hashlib
import json
import math
import re
import urllib.request
from pathlib import Path
from urllib.parse import quote_plus, urlencode

from django.core.management.base import BaseCommand, CommandError

from doctors.models import PublicClinicDirectory

BATCH_SIZE = 1000
GOOGLE_MAPS_SEARCH_BASE = 'https://www.google.com/maps/search/?api=1&query='
OVERPASS_ENDPOINTS = (
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
)
OVERPASS_TIMEOUT_SECONDS = 30
OVERPASS_USER_AGENT = 'GRAVIX-TECH-Clinic-Directory-Importer/1.0'

CSV_FIELD_ALIASES = {
    'name': (
        'clinic_name',
        'hospital_name',
        'facility_name',
        'facility',
        'clinic',
        'hospital',
        'doctor_name',
        'organisation',
        'organization',
        'name_of_clinic',
        'name_of_hospital',
        'name_of_facility',
        'name_of_the_clinic',
        'name_of_the_hospital',
        'clinic_hospital_name',
        'hospital_clinic_name',
        'hospital_or_clinic_name',
    ),
    'external_id': ('id', 'osm_id', 'facility_id', 'clinic_id', 'uid', 'unique_id'),
    'address': ('full_address', 'street', 'street_address', 'addr_full', 'location_address'),
    'city': ('town', 'village', 'locality', 'area', 'addr_city', 'addr_town', 'addr_village'),
    'taluka': ('taluk', 'block', 'subdistrict', 'sub_district', 'mandal', 'tehsil', 'tehsil_name'),
    'district': ('county', 'district_name', 'addr_district', 'addr_county'),
    'state': ('state_name', 'state_ut', 'province', 'region', 'addr_state'),
    'pincode': ('pin', 'pin_code', 'postal_code', 'postcode', 'zip', 'zip_code', 'addr_postcode'),
    'latitude': ('lat', 'y', 'lattitude'),
    'longitude': ('lon', 'lng', 'long', 'x'),
    'specialty': (
        'speciality',
        'specialties',
        'healthcare_speciality',
        'healthcare_specialty',
        'type',
        'facility_type',
    ),
    'medical_system': ('system', 'system_of_medicine', 'medicine_system'),
    'google_maps_url': ('maps_url', 'google_maps_link', 'map_url'),
    'source': ('data_source', 'dataset'),
}

MEDICAL_SYSTEM_ALIASES = {
    'ALLOPATHY': 'ALLOPATHY',
    'ALLOPATHIC': 'ALLOPATHY',
    'MODERN': 'ALLOPATHY',
    'GENERAL': 'ALLOPATHY',
    'GENERAL CLINIC': 'ALLOPATHY',
    'GENERAL PHYSICIAN': 'ALLOPATHY',
    'HOSPITAL': 'ALLOPATHY',
    'MULTI SPECIALTY': 'ALLOPATHY',
    'MULTISPECIALTY': 'ALLOPATHY',
    'MULTI SPECIALTY HOSPITAL': 'ALLOPATHY',
    'AYURVEDA': 'AYURVEDA',
    'AYURVEDIC': 'AYURVEDA',
    'HOMEOPATHY': 'HOMEOPATHY',
    'HOMEOPATHIC': 'HOMEOPATHY',
    'HOMOEOPATHY': 'HOMEOPATHY',
    'HOMOEOPATHIC': 'HOMEOPATHY',
    'DENTISTRY': 'DENTISTRY',
    'DENTAL': 'DENTISTRY',
    'UNANI': 'UNANI',
    'SIDDHA': 'SIDDHA',
    'NATUROPATHY': 'NATUROPATHY',
    'PHYSIOTHERAPY': 'PHYSIOTHERAPY',
}


def _normalize_key(value):
    return re.sub(r'[^a-z0-9]+', '_', (value or '').strip().casefold()).strip('_')


def _build_alias_map():
    alias_map = {}
    for field, aliases in CSV_FIELD_ALIASES.items():
        for alias in (field, *aliases):
            alias_map[_normalize_key(alias)] = field
    return alias_map


CSV_ALIAS_MAP = _build_alias_map()


def _clean_text(value, max_length):
    if value is None:
        return ''
    if isinstance(value, (list, tuple, set)):
        value = ' '.join(str(item) for item in value)
    cleaned = ' '.join(str(value).split())
    return cleaned[:max_length]


def _parse_coordinate(value, minimum, maximum):
    text = _clean_text(value, 40)
    if not text:
        return None
    try:
        number = float(text)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number) or number < minimum or number > maximum:
        return None
    return number


def _clean_pincode(value):
    text = _clean_text(value, 40)
    if not text:
        return ''
    match = re.search(r'\b(\d{6})\b', text)
    if match:
        return match.group(1)
    return re.sub(r'\D', '', text)[:12]


def _infer_medical_system(text):
    haystack = (text or '').casefold()
    if 'ayurved' in haystack:
        return 'AYURVEDA'
    if 'homeopath' in haystack or 'homoeopath' in haystack:
        return 'HOMEOPATHY'
    if 'dentist' in haystack or 'dental' in haystack:
        return 'DENTISTRY'
    if 'unani' in haystack:
        return 'UNANI'
    if 'siddha' in haystack:
        return 'SIDDHA'
    if 'naturopath' in haystack:
        return 'NATUROPATHY'
    if 'physiotherap' in haystack or 'physio' in haystack:
        return 'PHYSIOTHERAPY'
    return 'ALLOPATHY'


def _normalize_medical_system(provided, context=''):
    raw = _clean_text(provided, 120).upper()
    if raw in MEDICAL_SYSTEM_ALIASES:
        return MEDICAL_SYSTEM_ALIASES[raw]
    return _infer_medical_system(f'{raw} {context}')


def _google_maps_url(
    name,
    address,
    city,
    state,
    pincode,
    latitude,
    longitude,
    provided='',
):
    provided_url = _clean_text(provided, 500)
    if provided_url.startswith(('http://', 'https://')):
        return provided_url
    if latitude is not None and longitude is not None:
        return f'{GOOGLE_MAPS_SEARCH_BASE}{latitude},{longitude}'
    parts = []
    for part in (name, address, city, state, pincode):
        cleaned = _clean_text(part, 255)
        if cleaned and cleaned not in parts:
            parts.append(cleaned)
    if not parts:
        return ''
    return f'{GOOGLE_MAPS_SEARCH_BASE}{quote_plus(", ".join(parts))}'[:500]


def _deterministic_csv_id(
    name,
    address,
    city,
    taluka,
    district,
    state,
    pincode,
    latitude,
    longitude,
    specialty,
):
    parts = [
        name.casefold(),
        address.casefold(),
        city.casefold(),
        taluka.casefold(),
        district.casefold(),
        state.casefold(),
        pincode,
        '' if latitude is None else f'{latitude:.6f}',
        '' if longitude is None else f'{longitude:.6f}',
        specialty.casefold(),
    ]
    digest = hashlib.sha256('|'.join(parts).encode('utf-8')).hexdigest()
    return f'csv:{digest[:32]}'


def _csv_cell(row, header_index, field):
    index = header_index.get(field)
    if index is None or index >= len(row):
        return ''
    return row[index].strip() if row[index] is not None else ''


def _build_csv_clinic(row, header_index):
    name = _clean_text(_csv_cell(row, header_index, 'name'), 255)
    if not name:
        return None
    address = _clean_text(_csv_cell(row, header_index, 'address'), 1000)
    city = _clean_text(_csv_cell(row, header_index, 'city'), 120)
    taluka = _clean_text(_csv_cell(row, header_index, 'taluka'), 120)
    district = _clean_text(_csv_cell(row, header_index, 'district'), 120)
    state = _clean_text(_csv_cell(row, header_index, 'state'), 120)
    pincode = _clean_pincode(_csv_cell(row, header_index, 'pincode'))
    latitude = _parse_coordinate(_csv_cell(row, header_index, 'latitude'), -90, 90)
    longitude = _parse_coordinate(_csv_cell(row, header_index, 'longitude'), -180, 180)
    specialty = _clean_text(_csv_cell(row, header_index, 'specialty'), 120) or 'General Clinic'
    medical_system = _normalize_medical_system(
        _csv_cell(row, header_index, 'medical_system'),
        f'{specialty} {name}',
    )
    external_id = _clean_text(_csv_cell(row, header_index, 'external_id'), 120)
    if not external_id:
        external_id = _deterministic_csv_id(
            name,
            address,
            city,
            taluka,
            district,
            state,
            pincode,
            latitude,
            longitude,
            specialty,
        )
    return PublicClinicDirectory(
        external_id=external_id,
        name=name,
        specialty=specialty,
        medical_system=medical_system,
        address=address,
        city=city,
        taluka=taluka,
        district=district,
        state=state,
        pincode=pincode,
        latitude=latitude,
        longitude=longitude,
        google_maps_url=_google_maps_url(
            name,
            address,
            city,
            state,
            pincode,
            latitude,
            longitude,
            _csv_cell(row, header_index, 'google_maps_url'),
        ),
        source=_clean_text(_csv_cell(row, header_index, 'source'), 50) or 'OSM_INDIA',
    )


def _build_overpass_query(scope_kind, scope_name):
    escaped_name = _clean_text(scope_name, 120).replace('\\', '\\\\').replace('"', '\\"')
    if scope_kind == 'district':
        area_selector = (
            f'area["boundary"="administrative"]["admin_level"~"5|6"]'
            f'["name"="{escaped_name}"]->.searchArea;'
        )
    else:
        area_selector = (
            f'area["boundary"="administrative"]["admin_level"="4"]'
            f'["name"="{escaped_name}"]->.searchArea;'
        )
    return (
        '[out:json][timeout:25];'
        f'{area_selector}'
        '('
        'nwr["amenity"~"^(clinic|hospital|doctors)$"](area.searchArea);'
        'nwr["healthcare"](area.searchArea);'
        ');'
        'out center tags;'
    )


def _read_overpass_response(response):
    raw_payload = response.read()
    if not isinstance(raw_payload, (bytes, bytearray, str)):
        entered = response.__enter__()
        try:
            raw_payload = entered.read()
        finally:
            response.__exit__(None, None, None)
    if isinstance(raw_payload, (bytes, bytearray)):
        raw_payload = raw_payload.decode('utf-8')
    return json.loads(raw_payload)


def _fetch_overpass_elements(query):
    errors = []
    data = urlencode({'data': query}).encode('utf-8')
    for endpoint in OVERPASS_ENDPOINTS:
        request = urllib.request.Request(
            endpoint,
            data=data,
            headers={
                'User-Agent': OVERPASS_USER_AGENT,
                'Accept': 'application/json',
            },
            method='POST',
        )
        response = None
        try:
            response = urllib.request.urlopen(
                request,
                timeout=OVERPASS_TIMEOUT_SECONDS,
            )
            payload = _read_overpass_response(response)
            elements = payload.get('elements')
            if not isinstance(elements, list):
                raise ValueError('Overpass response is missing an elements list')
            return elements, errors
        except Exception as exc:
            errors.append(f'{endpoint}: {exc}')
        finally:
            close = getattr(response, 'close', None)
            if callable(close):
                close()
    return None, errors


def _first_tag(tags, *keys):
    for key in keys:
        value = _clean_text(tags.get(key), 255)
        if value:
            return value
    return ''


def _format_osm_specialty(value):
    parts = []
    for part in _clean_text(value, 255).split(';'):
        label = ' '.join(part.replace('_', ' ').split())
        if label:
            parts.append(label.title())
    return _clean_text(', '.join(parts), 120)


def _build_osm_clinic(element, scope_kind, scope_name):
    if not isinstance(element, dict):
        return None
    tags = element.get('tags')
    if not isinstance(tags, dict):
        tags = {}
    name = _clean_text(
        _first_tag(tags, 'name', 'name:en', 'official_name'),
        255,
    )
    element_type = _clean_text(element.get('type'), 20).lower()
    element_id = _clean_text(element.get('id'), 40)
    if not name or element_type not in {'node', 'way', 'relation'} or not element_id:
        return None

    latitude = _parse_coordinate(element.get('lat'), -90, 90)
    longitude = _parse_coordinate(element.get('lon'), -180, 180)
    if latitude is None or longitude is None:
        center = element.get('center')
        if isinstance(center, dict):
            if latitude is None:
                latitude = _parse_coordinate(center.get('lat'), -90, 90)
            if longitude is None:
                longitude = _parse_coordinate(center.get('lon'), -180, 180)

    scope_name = _clean_text(scope_name, 120)
    city = _clean_text(_first_tag(tags, 'addr:city', 'addr:town', 'addr:village'), 120)
    if not city and scope_kind == 'district':
        city = scope_name
    taluka = _clean_text(
        _first_tag(tags, 'addr:taluk', 'addr:taluka', 'addr:block', 'addr:suburb'),
        120,
    )
    district = _clean_text(_first_tag(tags, 'addr:district', 'addr:county'), 120)
    if not district and scope_kind == 'district':
        district = scope_name
    state = _clean_text(_first_tag(tags, 'addr:state'), 120)
    if not state and scope_kind == 'state':
        state = scope_name
    pincode = _clean_pincode(tags.get('addr:postcode'))

    address = _clean_text(tags.get('addr:full'), 1000)
    if not address:
        address_parts = []
        for part in (
            tags.get('addr:housenumber'),
            tags.get('addr:street'),
            tags.get('addr:suburb'),
            tags.get('addr:city'),
            tags.get('addr:district'),
            tags.get('addr:state'),
            tags.get('addr:postcode'),
        ):
            cleaned = _clean_text(part, 255)
            if cleaned and cleaned not in address_parts:
                address_parts.append(cleaned)
        address = ', '.join(address_parts)

    healthcare = _clean_text(tags.get('healthcare'), 60).casefold()
    amenity = _clean_text(tags.get('amenity'), 60).casefold()
    raw_specialty = _first_tag(
        tags,
        'healthcare:speciality',
        'healthcare:specialty',
        'speciality',
        'specialty',
    )
    if raw_specialty:
        specialty = _format_osm_specialty(raw_specialty) or 'General Clinic'
    else:
        if healthcare == 'hospital' or amenity == 'hospital':
            specialty = 'Multi-Specialty Hospital'
        elif healthcare in {'doctor', 'doctors'} or amenity == 'doctors':
            specialty = 'General Physician'
        else:
            specialty = 'General Clinic'

    medical_system = _normalize_medical_system(
        _first_tag(tags, 'healthcare:system', 'medical_system'),
        f'{raw_specialty} {healthcare} {amenity} {name}',
    )
    return PublicClinicDirectory(
        external_id=f'osm:{element_type}:{element_id}'[:120],
        name=name,
        specialty=specialty,
        medical_system=medical_system,
        address=address,
        city=city,
        taluka=taluka,
        district=district,
        state=state,
        pincode=pincode,
        latitude=latitude,
        longitude=longitude,
        google_maps_url=_google_maps_url(
            name,
            address,
            city,
            state,
            pincode,
            latitude,
            longitude,
        ),
        source='OSM_INDIA',
    )


class Command(BaseCommand):
    help = 'Bulk import All-India clinics and hospitals from CSV, or fetch them from OpenStreetMap by state/district.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--file',
            dest='file_path',
            help='Path to a CSV file containing clinic/hospital rows.',
        )
        location = parser.add_mutually_exclusive_group()
        location.add_argument(
            '--state',
            dest='state_name',
            help='Indian state name to fetch from OpenStreetMap via Overpass.',
        )
        location.add_argument(
            '--district',
            dest='district_name',
            help='Indian district name to fetch from OpenStreetMap via Overpass.',
        )

    def handle(self, *args, **options):
        file_path = options.get('file_path')
        state_name = _clean_text(options.get('state_name'), 120)
        district_name = _clean_text(options.get('district_name'), 120)
        if file_path:
            if state_name or district_name:
                raise CommandError('Use either --file or --state/--district, not both.')
            self._import_csv(file_path)
            return
        if state_name or district_name:
            scope_kind = 'state' if state_name else 'district'
            self._import_overpass(scope_kind, state_name or district_name)
            return
        raise CommandError('Provide --file <csv path> or --state/--district <name>.')

    def _import_csv(self, file_path):
        path = Path(file_path).expanduser()
        if not path.is_file():
            raise CommandError(f'CSV file not found: {path}')
        processed = 0
        skipped = 0
        batch = []
        try:
            with path.open('r', encoding='utf-8-sig', errors='replace', newline='') as handle:
                reader = csv.reader(handle)
                try:
                    raw_header = next(reader)
                except StopIteration as exc:
                    raise CommandError(f'CSV file is empty: {path}') from exc
                header_index = {}
                for index, raw_name in enumerate(raw_header):
                    field = CSV_ALIAS_MAP.get(_normalize_key(raw_name))
                    if field and field not in header_index:
                        header_index[field] = index
                if 'name' not in header_index:
                    raise CommandError(
                        'CSV file must include a name/clinic_name/hospital_name column.'
                    )
                for row in reader:
                    if not row or not any(cell and cell.strip() for cell in row):
                        continue
                    clinic = _build_csv_clinic(row, header_index)
                    if clinic is None:
                        skipped += 1
                        continue
                    batch.append(clinic)
                    processed += 1
                    if len(batch) >= BATCH_SIZE:
                        PublicClinicDirectory.objects.bulk_create(
                            batch,
                            ignore_conflicts=True,
                        )
                        batch = []
                if batch:
                    PublicClinicDirectory.objects.bulk_create(
                        batch,
                        ignore_conflicts=True,
                    )
                    batch = []
        except (OSError, csv.Error, UnicodeError) as exc:
            raise CommandError(f'Could not read CSV file {path}: {exc}') from exc
        total = PublicClinicDirectory.objects.count()
        self.stdout.write(
            self.style.SUCCESS(
                f'CSV import finished: {processed} rows processed, {skipped} rows skipped, '
                f'{total} directory records total.'
            )
        )

    def _import_overpass(self, scope_kind, scope_name):
        query = _build_overpass_query(scope_kind, scope_name)
        elements, errors = _fetch_overpass_elements(query)
        if elements is None:
            for error in errors:
                self.stderr.write(f'Overpass endpoint unavailable: {error}')
            self.stderr.write(
                f'Warning: OpenStreetMap is unavailable; skipped {scope_kind} '
                f'import for {scope_name}.'
            )
            return
        processed = 0
        skipped = 0
        batch = []
        for element in elements:
            clinic = _build_osm_clinic(element, scope_kind, scope_name)
            if clinic is None:
                skipped += 1
                continue
            batch.append(clinic)
            processed += 1
            if len(batch) >= BATCH_SIZE:
                PublicClinicDirectory.objects.bulk_create(batch, ignore_conflicts=True)
                batch = []
        if batch:
            PublicClinicDirectory.objects.bulk_create(batch, ignore_conflicts=True)
        total = PublicClinicDirectory.objects.count()
        self.stdout.write(
            self.style.SUCCESS(
                f'OSM import finished for {scope_kind} "{scope_name}": '
                f'{processed} elements processed, {skipped} skipped, '
                f'{total} directory records total.'
            )
        )
