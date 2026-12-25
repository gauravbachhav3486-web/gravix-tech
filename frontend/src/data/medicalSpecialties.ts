export type MedicalSystemCode =
  | 'ALLOPATHY'
  | 'HOMEOPATHY'
  | 'AYURVEDA'
  | 'UNANI'
  | 'SIDDHA'
  | 'NATUROPATHY'
  | 'OSTEOPATHY'
  | 'CHIROPRACTIC'
  | 'TCM'
  | 'DENTISTRY'
  | 'VETERINARY'
  | 'PHYSIOTHERAPY'
  | 'GENERAL'

export type MedicalSpecialty = {
  id: string
  name: string
  aliases: string[]
  categoryId: string
  degrees?: string[]
  medicalSystem?: string
}

export type MedicalSpecialtyCategory = {
  id: string
  label: string
  specialties: MedicalSpecialty[]
}

export const MEDICAL_SPECIALTY_CATEGORIES: MedicalSpecialtyCategory[] = [
  {
    id: 'medical-systems',
    label: 'Medical Systems',
    specialties: [
      {
        id: 'medical-system-allopathy',
        name: 'Allopathy',
        aliases: ['Allopathy', 'MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB', 'General Physician', 'heart dil'],
        categoryId: 'medical-systems',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'medical-system-ayurveda',
        name: 'Ayurveda',
        aliases: ['Ayurveda', 'BAMS', 'Ayurvedic Physician'],
        categoryId: 'medical-systems',
        degrees: ['BAMS'],
        medicalSystem: 'AYURVEDA',
      },
      {
        id: 'medical-system-homeopathy',
        name: 'Homeopathy',
        aliases: ['Homeopathy', 'BHMS', 'Homeopathic Consultant'],
        categoryId: 'medical-systems',
        degrees: ['BHMS'],
        medicalSystem: 'HOMEOPATHY',
      },
      {
        id: 'medical-system-unani',
        name: 'Unani',
        aliases: ['Unani', 'BUMS'],
        categoryId: 'medical-systems',
        degrees: ['BUMS'],
        medicalSystem: 'UNANI',
      },
      {
        id: 'medical-system-siddha',
        name: 'Siddha',
        aliases: ['Siddha', 'BSMS'],
        categoryId: 'medical-systems',
        degrees: ['BSMS'],
        medicalSystem: 'SIDDHA',
      },
      {
        id: 'medical-system-naturopathy-yoga',
        name: 'Naturopathy & Yoga',
        aliases: ['Naturopathy & Yoga', 'Naturopathy', 'Yoga', 'BNYS'],
        categoryId: 'medical-systems',
        degrees: ['BNYS'],
        medicalSystem: 'NATUROPATHY',
      },
      {
        id: 'medical-system-osteopathy',
        name: 'Osteopathy',
        aliases: ['Osteopathy', 'DO'],
        categoryId: 'medical-systems',
        degrees: ['DO'],
        medicalSystem: 'OSTEOPATHY',
      },
      {
        id: 'medical-system-chiropractic',
        name: 'Chiropractic',
        aliases: ['Chiropractic', 'DC'],
        categoryId: 'medical-systems',
        degrees: ['DC'],
        medicalSystem: 'CHIROPRACTIC',
      },
      {
        id: 'medical-system-tcm',
        name: 'Traditional Chinese Medicine',
        aliases: ['TCM', 'Traditional Chinese Medicine'],
        categoryId: 'medical-systems',
        degrees: ['TCM'],
        medicalSystem: 'TCM',
      },
      {
        id: 'medical-system-dentistry',
        name: 'Dentistry',
        aliases: ['Dentistry', 'BDS', 'MDS', 'Dentist', 'teeth daant'],
        categoryId: 'medical-systems',
        degrees: ['BDS', 'MDS'],
        medicalSystem: 'DENTISTRY',
      },
      {
        id: 'medical-system-veterinary',
        name: 'Veterinary Medicine',
        aliases: ['Veterinary Medicine', 'BVSc'],
        categoryId: 'medical-systems',
        degrees: ['BVSc'],
        medicalSystem: 'VETERINARY',
      },
    ],
  },
  {
    id: 'general-primary-care',
    label: 'General & Primary Care',
    specialties: [
      {
        id: 'spc-general-physician',
        name: 'General Physician / Internal Medicine Specialist',
        aliases: ['General Physician', 'GP', 'Internal Medicine'],
        categoryId: 'general-primary-care',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'spc-family-medicine',
        name: 'Family Medicine Physician',
        aliases: ['Family Medicine', 'Family Physician'],
        categoryId: 'general-primary-care',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'spc-pediatrician',
        name: 'Pediatrician',
        aliases: ['Pediatrician', 'Child', 'Baby', 'Bachon'],
        categoryId: 'general-primary-care',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'spc-geriatrician',
        name: 'Geriatrician',
        aliases: ['Geriatrician'],
        categoryId: 'general-primary-care',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'spc-hospitalist',
        name: 'Hospitalist',
        aliases: ['Hospitalist'],
        categoryId: 'general-primary-care',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'spc-intensivist',
        name: 'Intensivist / Critical Care Specialist (ICU)',
        aliases: ['Intensivist', 'Critical Care', 'ICU'],
        categoryId: 'general-primary-care',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'spc-emergency',
        name: 'Emergency Medicine Specialist',
        aliases: ['Emergency Medicine'],
        categoryId: 'general-primary-care',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'spc-preventive',
        name: 'Preventive Medicine Specialist',
        aliases: ['Preventive Medicine'],
        categoryId: 'general-primary-care',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'spc-occupational',
        name: 'Occupational Medicine Specialist',
        aliases: ['Occupational Medicine'],
        categoryId: 'general-primary-care',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'spc-sports',
        name: 'Sports Medicine Specialist',
        aliases: ['Sports Medicine'],
        categoryId: 'general-primary-care',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'spc-palliative',
        name: 'Palliative Care Specialist',
        aliases: ['Palliative Care'],
        categoryId: 'general-primary-care',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'spc-community',
        name: 'Community Medicine Specialist',
        aliases: ['Community Medicine'],
        categoryId: 'general-primary-care',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'spc-adolescent-medicine',
        name: 'Adolescent Medicine Specialist',
        aliases: ['Adolescent Medicine', 'Adolescent', 'Teenager', 'Adolescent Health'],
        categoryId: 'general-primary-care',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
    ],
  },
  {
    id: 'organ-system-specialists',
    label: 'Organ & System Specialists (Medical / Non-Surgical)',
    specialties: [
      {
        id: 'oss-cardiologist',
        name: 'Cardiologist',
        aliases: ['Cardiologist', 'Heart', 'Dil', 'Cardiac', 'Heart Attack', 'Heart Disease', 'heart dil'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-neurologist',
        name: 'Neurologist',
        aliases: ['Neurologist'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-gastroenterologist',
        name: 'Gastroenterologist',
        aliases: ['Gastroenterologist'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-hepatologist',
        name: 'Hepatologist',
        aliases: ['Hepatologist'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-nephrologist',
        name: 'Nephrologist',
        aliases: ['Nephrologist'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-pulmonologist',
        name: 'Pulmonologist',
        aliases: ['Pulmonologist'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-endocrinologist',
        name: 'Endocrinologist',
        aliases: ['Endocrinologist', 'Thyroid', 'Diabetes', 'Sugar', 'Diabetologist', 'sugar diabetes thyroid'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-dermatologist',
        name: 'Dermatologist',
        aliases: ['Dermatologist', 'Skin', 'Hair', 'Skin Hair', 'Twacha'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-trichologist',
        name: 'Trichologist',
        aliases: ['Trichologist'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-rheumatologist',
        name: 'Rheumatologist',
        aliases: ['Rheumatologist'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-oncologist',
        name: 'Oncologist',
        aliases: ['Oncologist'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-allergist',
        name: 'Allergist / Immunologist',
        aliases: ['Allergist', 'Immunologist', 'Allergy'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-infectious',
        name: 'Infectious Disease Specialist',
        aliases: ['Infectious Disease'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-psychiatrist',
        name: 'Psychiatrist',
        aliases: ['Psychiatrist'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-neonatologist',
        name: 'Neonatologist',
        aliases: ['Neonatologist'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-diabetologist',
        name: 'Diabetologist',
        aliases: ['Diabetologist', 'Diabetes', 'Sugar', 'Thyroid', 'sugar diabetes thyroid'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-somnologist',
        name: 'Somnologist',
        aliases: ['Somnologist'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
    ],
  },
  {
    id: 'surgeons-fertility-ivf',
    label: 'Surgeons & Fertility / IVF',
    specialties: [
      {
        id: 'ivf-fertility',
        name: 'IVF & Fertility Specialist (Reproductive Medicine)',
        aliases: ['IVF', 'Fertility', 'Reproductive Medicine', 'Pregnancy', 'Mahila', 'ivf fertility pregnancy'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-general',
        name: 'General Surgeon',
        aliases: ['General Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MS', 'MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-ortho',
        name: 'Orthopedic Surgeon',
        aliases: ['Orthopedic Surgeon', 'Bone', 'Joint', 'Haddi', 'bone joint haddi'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MS', 'MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-neurosurg',
        name: 'Neurosurgeon',
        aliases: ['Neurosurgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-cardiothoracic',
        name: 'Cardiothoracic Surgeon',
        aliases: ['Cardiothoracic Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-vascular',
        name: 'Vascular Surgeon',
        aliases: ['Vascular Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-plastic',
        name: 'Plastic & Reconstructive Surgeon',
        aliases: ['Plastic Surgeon', 'Reconstructive Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-cosmetic',
        name: 'Cosmetic / Aesthetic Surgeon',
        aliases: ['Cosmetic Surgeon', 'Aesthetic Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-pediatric',
        name: 'Pediatric Surgeon',
        aliases: ['Pediatric Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-urologist',
        name: 'Urologist',
        aliases: ['Urologist'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MS', 'MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-obgyn',
        name: 'Gynecologist & Obstetrician (OB/GYN)',
        aliases: ['OB/GYN', 'Gynecologist', 'Obstetrician', 'Obstetrics'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-opthalmologist',
        name: 'Ophthalmologist',
        aliases: ['Ophthalmologist'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-ent',
        name: 'ENT Specialist / Otolaryngologist',
        aliases: ['ENT', 'Otolaryngologist', 'Ear Nose Throat'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-surgical-oncology',
        name: 'Surgical Oncologist',
        aliases: ['Surgical Oncologist'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-bariatric',
        name: 'Bariatric Surgeon',
        aliases: ['Bariatric Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-colorectal',
        name: 'Colorectal Surgeon',
        aliases: ['Colorectal Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-transplant',
        name: 'Transplant Surgeon',
        aliases: ['Transplant Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-trauma',
        name: 'Trauma Surgeon',
        aliases: ['Trauma Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-maxillofacial',
        name: 'Maxillofacial Surgeon',
        aliases: ['Maxillofacial Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-hand',
        name: 'Hand Surgeon',
        aliases: ['Hand Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-spine',
        name: 'Spine Surgeon',
        aliases: ['Spine Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-laparoscopic',
        name: 'Laparoscopic Surgeon',
        aliases: ['Laparoscopic Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'sur-robotic',
        name: 'Robotic Surgeon',
        aliases: ['Robotic Surgeon'],
        categoryId: 'surgeons-fertility-ivf',
        degrees: ['MCh'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-wound-care',
        name: 'Wound Care Specialist',
        aliases: ['Wound Care', 'Diabetic Wound', 'Wound Specialist'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'oss-sleep-medicine',
        name: 'Sleep Medicine Specialist',
        aliases: ['Sleep Medicine', 'Sleep Specialist', 'Insomnia', 'Sleep'],
        categoryId: 'organ-system-specialists',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
    ],
  },
  {
    id: 'diagnostic-imaging-lab',
    label: 'Diagnostic, Imaging & Lab Specialists',
    specialties: [
      {
        id: 'diag-radiologist',
        name: 'Radiologist',
        aliases: ['Radiologist'],
        categoryId: 'diagnostic-imaging-lab',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'diag-interventional-radiologist',
        name: 'Interventional Radiologist',
        aliases: ['Interventional Radiologist'],
        categoryId: 'diagnostic-imaging-lab',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'diag-pathologist',
        name: 'Pathologist',
        aliases: ['Pathologist'],
        categoryId: 'diagnostic-imaging-lab',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'diag-microbiologist',
        name: 'Microbiologist',
        aliases: ['Microbiologist'],
        categoryId: 'diagnostic-imaging-lab',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'diag-biochemist',
        name: 'Medical Biochemist',
        aliases: ['Medical Biochemist'],
        categoryId: 'diagnostic-imaging-lab',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'diag-nuclear',
        name: 'Nuclear Medicine Specialist',
        aliases: ['Nuclear Medicine'],
        categoryId: 'diagnostic-imaging-lab',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'diag-geneticist',
        name: 'Clinical Geneticist',
        aliases: ['Clinical Geneticist'],
        categoryId: 'diagnostic-imaging-lab',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'diag-forensic',
        name: 'Forensic Pathologist',
        aliases: ['Forensic Pathologist'],
        categoryId: 'diagnostic-imaging-lab',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
    ],
  },
  {
    id: 'anesthesia-pain',
    label: 'Anesthesia & Pain Management',
    specialties: [
      {
        id: 'anes-anesthesiologist',
        name: 'Anesthesiologist',
        aliases: ['Anesthesiologist'],
        categoryId: 'anesthesia-pain',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'anes-pain',
        name: 'Pain Management Specialist',
        aliases: ['Pain Management'],
        categoryId: 'anesthesia-pain',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
    ],
  },
  {
    id: 'dental-specialties',
    label: 'Dental Specialties',
    specialties: [
      {
        id: 'dent-general',
        name: 'General Dentist',
        aliases: ['General Dentist', 'Dentist', 'Dentistry', 'teeth daant'],
        categoryId: 'dental-specialties',
        degrees: ['BDS', 'MDS'],
        medicalSystem: 'DENTISTRY',
      },
      {
        id: 'dent-ortho',
        name: 'Orthodontist',
        aliases: ['Orthodontist'],
        categoryId: 'dental-specialties',
        degrees: ['BDS', 'MDS'],
        medicalSystem: 'DENTISTRY',
      },
      {
        id: 'dent-endodontist',
        name: 'Endodontist',
        aliases: ['Endodontist'],
        categoryId: 'dental-specialties',
        degrees: ['BDS', 'MDS'],
        medicalSystem: 'DENTISTRY',
      },
      {
        id: 'dent-periodontist',
        name: 'Periodontist',
        aliases: ['Periodontist'],
        categoryId: 'dental-specialties',
        degrees: ['BDS', 'MDS'],
        medicalSystem: 'DENTISTRY',
      },
      {
        id: 'dent-prosthodontist',
        name: 'Prosthodontist',
        aliases: ['Prosthodontist'],
        categoryId: 'dental-specialties',
        degrees: ['BDS', 'MDS'],
        medicalSystem: 'DENTISTRY',
      },
      {
        id: 'dent-oral-maxillo',
        name: 'Oral & Maxillofacial Surgeon',
        aliases: ['Oral Surgeon', 'Maxillofacial Surgeon'],
        categoryId: 'dental-specialties',
        degrees: ['BDS', 'MDS'],
        medicalSystem: 'DENTISTRY',
      },
      {
        id: 'dent-pedodontist',
        name: 'Pedodontist',
        aliases: ['Pedodontist'],
        categoryId: 'dental-specialties',
        degrees: ['BDS', 'MDS'],
        medicalSystem: 'DENTISTRY',
      },
    ],
  },
  {
    id: 'rehabilitation-allied',
    label: 'Rehabilitation & Allied Medical',
    specialties: [
      {
        id: 'rehab-physiatrist',
        name: 'Physiatrist (PM&R)',
        aliases: ['Physiatrist', 'Physical Medicine', 'PM&R'],
        categoryId: 'rehabilitation-allied',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'rehab-physiotherapy',
        name: 'Physiotherapist',
        aliases: ['Physiotherapy', 'Physiotherapist', 'Physiotherapy Specialist'],
        categoryId: 'rehabilitation-allied',
        degrees: ['BPT'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'rehab-audiologist',
        name: 'Audiologist',
        aliases: ['Audiologist'],
        categoryId: 'rehabilitation-allied',
        degrees: ['MBBS', 'MD', 'MS', 'DM', 'MCh', 'DNB'],
        medicalSystem: 'ALLOPATHY',
      },
      {
        id: 'rehab-optometrist',
        name: 'Optometrist',
        aliases: ['Optometrist'],
        categoryId: 'rehabilitation-allied',
        degrees: ['BOPT'],
        medicalSystem: 'ALLOPATHY',
      },
    ],
  },
];

export const ALL_SPECIALTIES: MedicalSpecialty[] = MEDICAL_SPECIALTY_CATEGORIES.flatMap(
  (category) => category.specialties,
);

export const MEDICAL_SYSTEMS: MedicalSystemCode[] = [
  'ALLOPATHY',
  'HOMEOPATHY',
  'AYURVEDA',
  'UNANI',
  'SIDDHA',
  'NATUROPATHY',
  'OSTEOPATHY',
  'CHIROPRACTIC',
  'TCM',
  'DENTISTRY',
  'VETERINARY',
  'PHYSIOTHERAPY',
  'GENERAL',
];

export const MEDICAL_SYSTEM_LABELS: Record<string, string> = {
  ALLOPATHY: 'Allopathy',
  HOMEOPATHY: 'Homeopathy',
  AYURVEDA: 'Ayurveda',
  UNANI: 'Unani',
  SIDDHA: 'Siddha',
  NATUROPATHY: 'Naturopathy & Yoga',
  OSTEOPATHY: 'Osteopathy',
  CHIROPRACTIC: 'Chiropractic',
  TCM: 'Traditional Chinese Medicine',
  DENTISTRY: 'Dentistry',
  VETERINARY: 'Veterinary Medicine',
  PHYSIOTHERAPY: 'Physiotherapy',
  GENERAL: 'General & Primary Care',
};

export const FILTER_MEDICAL_SYSTEMS: Array<{ code: MedicalSystemCode; label: string }> = MEDICAL_SYSTEMS.map(
  (code) => ({ code, label: MEDICAL_SYSTEM_LABELS[code] }),
);

export const getMedicalSystemLabel = (medicalSystem?: string): string => {
  const code = (medicalSystem ?? 'ALLOPATHY').trim().toUpperCase()
  return MEDICAL_SYSTEM_LABELS[code] ?? MEDICAL_SYSTEM_LABELS.ALLOPATHY
};

export const groupSpecialtiesByCategory = (
  items: MedicalSpecialty[],
): Array<{ category: MedicalSpecialtyCategory; specialties: MedicalSpecialty[] }> => {
  const groups: Array<{ category: MedicalSpecialtyCategory; specialties: MedicalSpecialty[] }> = []
  const seenCategoryIds = new Set<string>()
  for (const category of MEDICAL_SPECIALTY_CATEGORIES) {
    const specialties = items.filter((item) => item.categoryId === category.id)
    if (specialties.length === 0) continue
    groups.push({ category, specialties })
    seenCategoryIds.add(category.id)
  }
  const unmatched = items.filter((item) => !seenCategoryIds.has(item.categoryId))
  if (unmatched.length > 0) {
    groups.push({
      category: { id: 'other', label: 'Other', specialties: unmatched },
      specialties: unmatched,
    })
  }
  return groups
};

export const searchSpecialties = (
  query: string,
  medicalSystem?: MedicalSystemCode | string,
): MedicalSpecialty[] => {
  const needle = (query || '').trim().toLowerCase()
  const systemCode =
    medicalSystem && String(medicalSystem).trim().toUpperCase() !== 'ALL'
      ? String(medicalSystem).trim().toUpperCase()
      : null
  const candidates = systemCode
    ? ALL_SPECIALTIES.filter(
        (item) => (item.medicalSystem ?? '').toUpperCase() === systemCode,
      )
    : ALL_SPECIALTIES

  if (!needle) return candidates

  const scored: Array<{ item: MedicalSpecialty; score: number }> = []
  for (const item of candidates) {
    const haystacks = [item.name, ...item.aliases].map((value) => value.toLowerCase())
    let score = 0
    for (const hay of haystacks) {
      if (hay === needle) score += 10
      else if (hay.startsWith(needle)) score += 6
      else if (hay.includes(needle)) score += 3
    }
    if (score > 0) scored.push({ item, score })
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item)
}

export const resolveSpecialtyId = (name: string): string | null => {
  const needle = (name || '').trim().toLowerCase()
  if (!needle) return null
  const hit = ALL_SPECIALTIES.find(
    (item) =>
      item.name.toLowerCase() === needle ||
      item.aliases.some((alias) => alias.toLowerCase() === needle),
  )
  return hit ? hit.id : null
}
