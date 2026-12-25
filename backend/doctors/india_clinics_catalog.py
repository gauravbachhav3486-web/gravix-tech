import re
from urllib.parse import quote_plus


GOOGLE_MAPS_SEARCH_URL = 'https://www.google.com/maps/search/?api=1&query='
CLINIC_CLAIM_PATH = '/doctor-signup?claim=1'

PLACE_ALIASES = {
    'allahabad': 'Prayagraj',
    'aurangabad': 'Chhatrapati Sambhajinagar',
    'bangalore': 'Bengaluru',
    'baroda': 'Vadodara',
    'bombay': 'Mumbai',
    'calcutta': 'Kolkata',
    'cochin': 'Kochi',
    'gurgaon': 'Gurugram',
    'madras': 'Chennai',
    'malegaon camp': 'Malegaon',
    'mysore': 'Mysuru',
    'trivandrum': 'Thiruvananthapuram',
}

PINCODE_CITY_FALLBACKS = {
    '110': {'area': 'New Delhi', 'taluka': '', 'district': 'New Delhi', 'state': 'Delhi'},
    '160': {'area': 'Chandigarh', 'taluka': '', 'district': 'Chandigarh', 'state': 'Chandigarh'},
    '194': {'area': 'Leh', 'taluka': '', 'district': 'Leh', 'state': 'Ladakh'},
    '221': {'area': 'Varanasi', 'taluka': '', 'district': 'Varanasi', 'state': 'Uttar Pradesh'},
    '226': {'area': 'Lucknow', 'taluka': '', 'district': 'Lucknow', 'state': 'Uttar Pradesh'},
    '302': {'area': 'Jaipur', 'taluka': '', 'district': 'Jaipur', 'state': 'Rajasthan'},
    '380': {'area': 'Ahmedabad', 'taluka': '', 'district': 'Ahmedabad', 'state': 'Gujarat'},
    '395': {'area': 'Surat', 'taluka': '', 'district': 'Surat', 'state': 'Gujarat'},
    '400': {'area': 'Mumbai', 'taluka': '', 'district': 'Mumbai', 'state': 'Maharashtra'},
    '403': {'area': 'Panaji', 'taluka': '', 'district': 'North Goa', 'state': 'Goa'},
    '411': {'area': 'Pune', 'taluka': '', 'district': 'Pune', 'state': 'Maharashtra'},
    '416': {'area': 'Kolhapur', 'taluka': '', 'district': 'Kolhapur', 'state': 'Maharashtra'},
    '422': {'area': 'Nashik', 'taluka': '', 'district': 'Nashik', 'state': 'Maharashtra'},
    '423': {'area': 'Malegaon', 'taluka': 'Malegaon', 'district': 'Nashik', 'state': 'Maharashtra'},
    '431': {'area': 'Chhatrapati Sambhajinagar', 'taluka': '', 'district': 'Chhatrapati Sambhajinagar', 'state': 'Maharashtra'},
    '440': {'area': 'Nagpur', 'taluka': '', 'district': 'Nagpur', 'state': 'Maharashtra'},
    '452': {'area': 'Indore', 'taluka': '', 'district': 'Indore', 'state': 'Madhya Pradesh'},
    '500': {'area': 'Hyderabad', 'taluka': '', 'district': 'Hyderabad', 'state': 'Telangana'},
    '560': {'area': 'Bengaluru', 'taluka': '', 'district': 'Bengaluru Urban', 'state': 'Karnataka'},
    '600': {'area': 'Chennai', 'taluka': '', 'district': 'Chennai', 'state': 'Tamil Nadu'},
    '605': {'area': 'Puducherry', 'taluka': '', 'district': 'Puducherry', 'state': 'Puducherry'},
    '700': {'area': 'Kolkata', 'taluka': '', 'district': 'Kolkata', 'state': 'West Bengal'},
    '737': {'area': 'Gangtok', 'taluka': '', 'district': 'Gangtok', 'state': 'Sikkim'},
    '744': {'area': 'Port Blair', 'taluka': '', 'district': 'South Andaman', 'state': 'Andaman and Nicobar Islands'},
    '790': {'area': '', 'taluka': '', 'district': '', 'state': 'Arunachal Pradesh'},
    '791': {'area': '', 'taluka': '', 'district': '', 'state': 'Arunachal Pradesh'},
    '792': {'area': '', 'taluka': '', 'district': '', 'state': 'Arunachal Pradesh'},
    '793': {'area': 'Shillong', 'taluka': '', 'district': 'East Khasi Hills', 'state': 'Meghalaya'},
    '795': {'area': 'Imphal', 'taluka': '', 'district': 'Imphal West', 'state': 'Manipur'},
    '796': {'area': 'Aizawl', 'taluka': '', 'district': 'Aizawl', 'state': 'Mizoram'},
    '797': {'area': 'Kohima', 'taluka': '', 'district': 'Kohima', 'state': 'Nagaland'},
    '799': {'area': 'Agartala', 'taluka': '', 'district': 'West Tripura', 'state': 'Tripura'},
    '248': {'area': 'Dehradun', 'taluka': '', 'district': 'Dehradun', 'state': 'Uttarakhand'},
    '249': {'area': '', 'taluka': '', 'district': '', 'state': 'Uttarakhand'},
    '262': {'area': '', 'taluka': '', 'district': '', 'state': 'Uttarakhand'},
    '263': {'area': 'Nainital', 'taluka': '', 'district': 'Nainital', 'state': 'Uttarakhand'},
}

PINCODE_STATE_FALLBACKS = {
    '11': 'Delhi',
    '12': 'Haryana',
    '13': 'Haryana',
    '14': 'Punjab',
    '15': 'Punjab',
    '16': 'Punjab',
    '17': 'Himachal Pradesh',
    '18': 'Jammu and Kashmir',
    '19': 'Jammu and Kashmir',
    '20': 'Uttar Pradesh',
    '21': 'Uttar Pradesh',
    '22': 'Uttar Pradesh',
    '23': 'Uttar Pradesh',
    '24': 'Uttar Pradesh',
    '25': 'Uttar Pradesh',
    '26': 'Uttar Pradesh',
    '27': 'Uttar Pradesh',
    '28': 'Uttar Pradesh',
    '30': 'Rajasthan',
    '31': 'Rajasthan',
    '32': 'Rajasthan',
    '33': 'Rajasthan',
    '34': 'Rajasthan',
    '36': 'Gujarat',
    '37': 'Gujarat',
    '38': 'Gujarat',
    '39': 'Gujarat',
    '40': 'Maharashtra',
    '41': 'Maharashtra',
    '42': 'Maharashtra',
    '43': 'Maharashtra',
    '44': 'Maharashtra',
    '45': 'Madhya Pradesh',
    '46': 'Madhya Pradesh',
    '47': 'Madhya Pradesh',
    '48': 'Madhya Pradesh',
    '49': 'Chhattisgarh',
    '50': 'Telangana',
    '51': 'Andhra Pradesh',
    '52': 'Andhra Pradesh',
    '53': 'Andhra Pradesh',
    '56': 'Karnataka',
    '57': 'Karnataka',
    '58': 'Karnataka',
    '59': 'Karnataka',
    '60': 'Tamil Nadu',
    '61': 'Tamil Nadu',
    '62': 'Tamil Nadu',
    '63': 'Tamil Nadu',
    '64': 'Tamil Nadu',
    '67': 'Kerala',
    '68': 'Kerala',
    '69': 'Kerala',
    '70': 'West Bengal',
    '71': 'West Bengal',
    '72': 'West Bengal',
    '73': 'West Bengal',
    '74': 'West Bengal',
    '75': 'Odisha',
    '76': 'Odisha',
    '77': 'Odisha',
    '78': 'Assam',
    '79': 'North East India',
    '80': 'Bihar',
    '81': 'Bihar',
    '82': 'Jharkhand',
    '83': 'Jharkhand',
    '84': 'Bihar',
    '85': 'Bihar',
}

PINCODE_PREFIX_FALLBACKS = {
    **{
        code: {
            'area': '',
            'taluka': '',
            'district': '',
            'state': state,
        }
        for code, state in PINCODE_STATE_FALLBACKS.items()
    },
    **PINCODE_CITY_FALLBACKS,
}


_RAW_CLINICS = [
    ('Kilbil Balrugnalaya', 'Pediatrics & Newborn Care', 'Allopathy', 'Royal Hub, First Floor, Opposite Court, Malegaon Camp Road, Malegaon, Nashik, Maharashtra 423203', 'Camp Road', 'Malegaon', 'Malegaon', 'Nashik', 'Maharashtra', '423203'),
    ('Chaitanya Accident & Trauma Care Centre', 'Emergency & Trauma Care', 'Allopathy', 'Motibag Naka, Opposite Nanavati Petrol Pump, Old Agra Road, Malegaon, Nashik, Maharashtra 423203', 'Motibag Naka', 'Malegaon', 'Malegaon', 'Nashik', 'Maharashtra', '423203'),
    ('Gurukrupa Hospital & Critical Care Center', 'Critical Care & General Medicine', 'Hospital', 'Nampur Road, Near Bhosale Petrol Pump, Malegaon, Nashik, Maharashtra 423203', '', 'Malegaon', 'Malegaon', 'Nashik', 'Maharashtra', '423203'),
    ('Mamco Jankalyan Trust Hospital', 'Multi-Specialty & Charitable Care', 'Hospital', 'Mamco Corner, Camp Road, Near Mauli Hospital, Malegaon, Nashik, Maharashtra 423203', 'Camp Road', 'Malegaon', 'Malegaon', 'Nashik', 'Maharashtra', '423203'),
    ('Wadia Hospital', 'Multi-Specialty & Charitable Care', 'Hospital', 'Malegaon Camp, Malegaon, Nashik, Maharashtra 423203', 'Malegaon Camp', 'Malegaon', 'Malegaon', 'Nashik', 'Maharashtra', '423203'),
    ('Kale Surgical Hospital', 'General & Laparoscopic Surgery', 'Allopathy', 'Behind Jaju Hospital, Satana Road, Sangmeshwar, Malegaon, Nashik, Maharashtra 423203', 'Satana Road', 'Malegaon', 'Malegaon', 'Nashik', 'Maharashtra', '423203'),
    ("Bora Children's Hospital", 'Pediatrics & Maternity', 'Allopathy', 'Savta Nagar, Sangmeshwar, Malegaon, Nashik, Maharashtra 423203', 'Savta Nagar', 'Malegaon', 'Malegaon', 'Nashik', 'Maharashtra', '423203'),
    ('Indu Memorial Hospital', 'General Surgery & Maternity', 'Allopathy', 'Shree Sanket Empire, Behind District Court, State Bank Road, Malegaon, Nashik, Maharashtra 423203', '', 'Malegaon', 'Malegaon', 'Nashik', 'Maharashtra', '423203'),
    ('Diya Eye Care Hospital', 'Ophthalmology & Eye Care', 'Allopathy', 'Tirupati Complex, Opposite Lodha Market, Malegaon, Nashik, Maharashtra 423203', '', 'Malegaon', 'Malegaon', 'Nashik', 'Maharashtra', '423203'),
    ('Heart & Soul Super Speciality Hospital', 'Cardiology & Cardiac Care', 'Allopathy', 'Gagangiri Complex, Ekatamat Chowk, Camp, Malegaon, Nashik, Maharashtra 423105', 'Camp', 'Malegaon', 'Malegaon', 'Nashik', 'Maharashtra', '423105'),
    ('Civil Hospital, Malegaon', 'Government Multi-Specialty & Emergency Care', 'Hospital', 'Main Road, Hudco Colony, Dnyane, Malegaon, Nashik, Maharashtra 423203', 'Dnyane', 'Malegaon', 'Malegaon', 'Nashik', 'Maharashtra', '423203'),
    ('Sai Sahyadri Multispeciality Hospital', 'Multi-Specialty', 'Hospital', 'Panjarapol Shopping Complex, Near Shivaji Maharaj Putala, Old Agra Road, Malegaon, Nashik, Maharashtra 423203', 'Old Agra Road', 'Malegaon', 'Malegaon', 'Nashik', 'Maharashtra', '423203'),
    ('Life Line Hospital', 'Multi-Specialty & Emergency Care', 'Hospital', 'Shop No. 1, Indor Plaza, S. No. 24/2, Plot No. 43, Old Agra Road, Nayapura, Malegaon, Nashik, Maharashtra 423203', 'Old Agra Road', 'Malegaon', 'Malegaon', 'Nashik', 'Maharashtra', '423203'),

    ('Sahyadri Super Speciality Hospital, Nashik', 'Multi-Specialty', 'Hospital', 'Mumbai-Agra Road, Wadala Road, Near Dwarka Circle, Nashik, Maharashtra 422001', '', 'Nashik', 'Nashik', 'Nashik', 'Maharashtra', '422001'),
    ('Apollo Hospitals Nashik', 'Multi-Specialty', 'Hospital', 'Plot No. 1, Swaminarayan Nagar, New Adgaon Naka, Panchavati, Nashik, Maharashtra 422003', 'Panchavati', 'Nashik', 'Nashik', 'Nashik', 'Maharashtra', '422003'),
    ('Ashoka Medicover Hospital', 'Multi-Specialty', 'Hospital', 'Shree Sant Savata Mali Marg, Parab Nagar, Indira Nagar, Nashik, Maharashtra 422006', 'Indira Nagar', 'Nashik', 'Nashik', 'Nashik', 'Maharashtra', '422006'),
    ('HCG Manavata Cancer Centre', 'Oncology', 'Allopathy', 'Near Mylan Circle, Mumbai Naka, Nashik, Maharashtra 422002', 'Mumbai Naka', 'Nashik', 'Nashik', 'Nashik', 'Maharashtra', '422002'),
    ('Wockhardt Super Speciality Hospital, Nashik', 'Multi-Specialty', 'Hospital', 'Wani House, Mumbai-Agra National Highway, Wadala Naka, Nashik, Maharashtra 422001', 'Wadala Naka', 'Nashik', 'Nashik', 'Nashik', 'Maharashtra', '422001'),
    ('Apex Superspeciality Hospital & Research Centre', 'Multi-Specialty', 'Hospital', 'Near Amrutdham Bus Stop, Mumbai-Agra Highway, Panchavati, Nashik, Maharashtra 422003', 'Panchavati', 'Nashik', 'Nashik', 'Nashik', 'Maharashtra', '422003'),
    ('Ashwini Multispeciality Hospital', 'Multi-Specialty', 'Hospital', 'Chowk No. 5, Behind Hotel Prakash, Mumbai Naka, Govind Nagar, Nashik, Maharashtra 422009', 'Govind Nagar', 'Nashik', 'Nashik', 'Nashik', 'Maharashtra', '422009'),
    ('Sujata Birla Hospital', 'Multi-Specialty', 'Hospital', 'Opposite Bytco College, Nashik Road, Nashik, Maharashtra 422101', 'Nashik Road', 'Nashik', 'Nashik', 'Nashik', 'Maharashtra', '422101'),
    ('Deolali Super Speciality Hospital', 'Multi-Specialty', 'Hospital', 'Madhoor Complex, Near Laxmi Narayan Temple, Deolali Camp, Nashik, Maharashtra 422101', 'Deolali Camp', 'Nashik', 'Nashik', 'Nashik', 'Maharashtra', '422101'),
    ('Sunrise Critical Care Hospital & Research Centre', 'Critical Care & Multi-Specialty', 'Hospital', '3rd Floor, Suyojit Modern Point, Opposite Police Parade Ground, Sharanpur Road, Nashik, Maharashtra 422002', 'Sharanpur Road', 'Nashik', 'Nashik', 'Nashik', 'Maharashtra', '422002'),

    ('Sahyadri Super Speciality Hospital, Kothrud', 'Multi-Specialty', 'Hospital', 'Plot No. 153, Kothrud, Pune, Maharashtra 411038', 'Kothrud', 'Pune', 'Haveli', 'Pune', 'Maharashtra', '411038'),
    ('Ruby Hall Clinic', 'Multi-Specialty', 'Hospital', '40 Sassoon Road, Pune, Maharashtra 411001', '', 'Pune', 'Haveli', 'Pune', 'Maharashtra', '411001'),
    ('Jehangir Hospital', 'Multi-Specialty', 'Hospital', '32 Sassoon Road, Pune, Maharashtra 411001', '', 'Pune', 'Haveli', 'Pune', 'Maharashtra', '411001'),
    ('Sassoon General Hospital', 'Government Multi-Specialty', 'Hospital', 'Near Pune Railway Station, Sassoon Road, Pune, Maharashtra 411001', '', 'Pune', 'Haveli', 'Pune', 'Maharashtra', '411001'),
    ('Deenanath Mangeshkar Hospital', 'Multi-Specialty', 'Hospital', 'Erandwane, Near Mhatre Bridge, Pune, Maharashtra 411004', 'Erandwane', 'Pune', 'Haveli', 'Pune', 'Maharashtra', '411004'),
    ('Poona Hospital & Research Centre', 'Multi-Specialty', 'Hospital', '27 Sadashiv Peth, Pune, Maharashtra 411030', 'Sadashiv Peth', 'Pune', 'Haveli', 'Pune', 'Maharashtra', '411030'),
    ('Inlaks & Budhrani Hospital', 'Multi-Specialty', 'Hospital', '7-9 Koregaon Park, Pune, Maharashtra 411001', 'Koregaon Park', 'Pune', 'Haveli', 'Pune', 'Maharashtra', '411001'),
    ('KEM Hospital Pune', 'Multi-Specialty', 'Hospital', '489 Rasta Peth, Sardar Moodliar Road, Pune, Maharashtra 411011', 'Rasta Peth', 'Pune', 'Haveli', 'Pune', 'Maharashtra', '411011'),
    ('Sahyadri Hospital Hadapsar', 'Multi-Specialty', 'Hospital', 'Plot No. 54, Hadapsar, Pune, Maharashtra 411028', 'Hadapsar', 'Pune', 'Haveli', 'Pune', 'Maharashtra', '411028'),
    ('Manipal Hospital Baner', 'Multi-Specialty', 'Hospital', 'Survey No. 111/11, Baner Road, Pune, Maharashtra 411045', 'Baner', 'Pune', 'Haveli', 'Pune', 'Maharashtra', '411045'),
    ('Tilak Ayurved Mahavidyalaya & Hospital', 'Ayurveda', 'Ayurveda', '487/488 Rasta Peth, Pune, Maharashtra 411011', 'Rasta Peth', 'Pune', 'Haveli', 'Pune', 'Maharashtra', '411011'),
    ('Dr. D. Y. Patil Dental College & Hospital', 'Dentistry', 'Dentistry', 'Pimpri, Pune, Maharashtra 411018', 'Pimpri', 'Pune', 'Haveli', 'Pune', 'Maharashtra', '411018'),
    ('Government Dental College & Hospital, Pune', 'Dentistry', 'Dentistry', 'Near Sassoon Hospital, Pune, Maharashtra 411001', '', 'Pune', 'Haveli', 'Pune', 'Maharashtra', '411001'),

    ('King Edward Memorial (KEM) Hospital', 'Government Multi-Specialty', 'Hospital', 'Acharya Donde Marg, Parel, Mumbai, Maharashtra 400012', 'Parel', 'Mumbai', 'Mumbai', 'Mumbai', 'Maharashtra', '400012'),
    ('Lokmanya Tilak Municipal General Hospital (Sion Hospital)', 'Government Multi-Specialty', 'Hospital', 'Dr. Babasaheb Ambedkar Road, Sion, Mumbai, Maharashtra 400022', 'Sion', 'Mumbai', 'Mumbai', 'Mumbai', 'Maharashtra', '400022'),
    ('B.Y.L. Nair Charitable Hospital', 'Government Multi-Specialty', 'Hospital', 'Dr. A.L. Nair Road, Mumbai Central, Mumbai, Maharashtra 400008', 'Mumbai Central', 'Mumbai', 'Mumbai', 'Mumbai', 'Maharashtra', '400008'),
    ('Bhabha Hospital, Bandra', 'Government Multi-Specialty', 'Hospital', 'Near Bandra Talkies, Bandra West, Mumbai, Maharashtra 400050', 'Bandra West', 'Mumbai', 'Mumbai', 'Mumbai', 'Maharashtra', '400050'),
    ('Lilavati Hospital & Research Centre', 'Multi-Specialty', 'Hospital', 'A-791, Bandra Reclamation, Bandra West, Mumbai, Maharashtra 400050', 'Bandra West', 'Mumbai', 'Mumbai', 'Mumbai', 'Maharashtra', '400050'),
    ('Kokilaben Dhirubhai Ambani Hospital', 'Multi-Specialty', 'Hospital', 'Rao Saheb Achutrao Patwardhan Marg, Four Bungalows, Andheri West, Mumbai, Maharashtra 400053', 'Andheri West', 'Mumbai', 'Mumbai', 'Mumbai', 'Maharashtra', '400053'),
    ('Nanavati Max Super Speciality Hospital', 'Multi-Specialty', 'Hospital', 'Swami Vivekanand Road, Vile Parle West, Mumbai, Maharashtra 400056', 'Vile Parle West', 'Mumbai', 'Mumbai', 'Mumbai', 'Maharashtra', '400056'),
    ('P.D. Hinduja National Hospital & Medical Research Centre', 'Multi-Specialty', 'Hospital', 'Veer Savarkar Marg, Mahim, Mumbai, Maharashtra 400016', 'Mahim', 'Mumbai', 'Mumbai', 'Mumbai', 'Maharashtra', '400016'),
    ('Sir H.N. Reliance Foundation Hospital', 'Multi-Specialty', 'Hospital', 'Prarthana Samaj, Raja Ram Mohan Roy Road, Girgaon, Mumbai, Maharashtra 400004', 'Girgaon', 'Mumbai', 'Mumbai', 'Mumbai', 'Maharashtra', '400004'),
    ('Jaslok Hospital & Research Centre', 'Multi-Specialty', 'Hospital', '15 Dr. Deshmukh Marg, Peddar Road, Mumbai, Maharashtra 400026', 'Peddar Road', 'Mumbai', 'Mumbai', 'Mumbai', 'Maharashtra', '400026'),
    ('Bombay Hospital & Medical Research Centre', 'Multi-Specialty', 'Hospital', '12 New Marine Lines, Mumbai, Maharashtra 400020', 'Marine Lines', 'Mumbai', 'Mumbai', 'Mumbai', 'Maharashtra', '400020'),
    ('Tata Memorial Hospital', 'Oncology', 'Allopathy', 'Dr. Ernest Borges Road, Parel, Mumbai, Maharashtra 400012', 'Parel', 'Mumbai', 'Mumbai', 'Mumbai', 'Maharashtra', '400012'),
    ('M.A. Podar Hospital (Ayurvedic)', 'Ayurveda', 'Ayurveda', 'Dr. Annie Besant Road, Worli, Mumbai, Maharashtra 400018', 'Worli', 'Mumbai', 'Mumbai', 'Mumbai', 'Maharashtra', '400018'),
    ('Nair Hospital Dental College', 'Dentistry', 'Dentistry', 'Dr. A.L. Nair Road, Mumbai Central, Mumbai, Maharashtra 400008', 'Mumbai Central', 'Mumbai', 'Mumbai', 'Mumbai', 'Maharashtra', '400008'),

    ('Government Medical College & Hospital, Nagpur', 'Government Multi-Specialty', 'Hospital', 'Hanuman Nagar, Medical Square, Nagpur, Maharashtra 440003', '', 'Nagpur', 'Nagpur', 'Nagpur', 'Maharashtra', '440003'),
    ('AIIMS Nagpur', 'Government Multi-Specialty', 'Hospital', 'MIHAN, Sumthana, Nagpur, Maharashtra 441108', 'MIHAN', 'Nagpur', 'Nagpur', 'Nagpur', 'Maharashtra', '441108'),
    ('Kingsway Hospital', 'Multi-Specialty', 'Hospital', '44, SPANV, Kingsway Road, Near Kasturchand Park, Nagpur, Maharashtra 440001', '', 'Nagpur', 'Nagpur', 'Nagpur', 'Maharashtra', '440001'),
    ('Wockhardt Super Speciality Hospital, Nagpur', 'Multi-Specialty', 'Hospital', '1643, North Ambazari Road, Shankar Nagar, Nagpur, Maharashtra 440033', 'Shankar Nagar', 'Nagpur', 'Nagpur', 'Nagpur', 'Maharashtra', '440033'),
    ('Arneja Institute of Cardiology', 'Cardiology', 'Allopathy', 'Plot No. 123, Behind Somalwar High School, Ramdaspeth, Nagpur, Maharashtra 440010', 'Ramdaspeth', 'Nagpur', 'Nagpur', 'Nagpur', 'Maharashtra', '440010'),
    ('Max Super Speciality Hospital, Nagpur', 'Multi-Specialty', 'Hospital', '232, Mankapur, Koradi Road, Byramji Town, Nagpur, Maharashtra 440030', 'Byramji Town', 'Nagpur', 'Nagpur', 'Nagpur', 'Maharashtra', '440030'),
    ('Mahatme Hospitals', 'Multi-Specialty', 'Hospital', 'Chhatrapati Square, 16 Wardha Road, Nagpur, Maharashtra 440015', '', 'Nagpur', 'Nagpur', 'Nagpur', 'Maharashtra', '440015'),
    ('Government Ayurved College & Hospital, Nagpur', 'Ayurveda', 'Ayurveda', 'Raje Raghuji Nagar, Nagpur, Maharashtra 440009', '', 'Nagpur', 'Nagpur', 'Nagpur', 'Maharashtra', '440009'),
    ('Government Dental College & Hospital, Nagpur', 'Dentistry', 'Dentistry', 'Medical Square, Hanuman Nagar, Nagpur, Maharashtra 440003', '', 'Nagpur', 'Nagpur', 'Nagpur', 'Maharashtra', '440003'),

    ('Government Medical College & Hospital, Chhatrapati Sambhajinagar', 'Government Multi-Specialty', 'Hospital', 'Panchakki Road, Chhatrapati Sambhajinagar, Maharashtra 431001', '', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar', 'Maharashtra', '431001'),
    ('MGM Medical College & Hospital', 'Multi-Specialty', 'Hospital', 'N-6, CIDCO, Chhatrapati Sambhajinagar, Maharashtra 431003', 'CIDCO', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar', 'Maharashtra', '431003'),
    ('Kamalnayan Bajaj Hospital', 'Multi-Specialty', 'Hospital', 'N-5, CIDCO, Chhatrapati Sambhajinagar, Maharashtra 431003', 'CIDCO', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar', 'Maharashtra', '431003'),
    ('Seth Nandlal Dhoot Hospital', 'Multi-Specialty', 'Hospital', 'A-1, MIDC, Chikalthana, Chhatrapati Sambhajinagar, Maharashtra 431005', 'Chikalthana', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar', 'Maharashtra', '431005'),
    ('United CIIGMA Hospital', 'Multi-Specialty', 'Hospital', 'Aurangabad-Jalna Road, CIDCO, Chhatrapati Sambhajinagar, Maharashtra 431005', 'CIDCO', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar', 'Maharashtra', '431005'),
    ('Government Dental College & Hospital, Chhatrapati Sambhajinagar', 'Dentistry', 'Dentistry', 'Panchakki Road, Chhatrapati Sambhajinagar, Maharashtra 431001', '', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar', 'Maharashtra', '431001'),

    ('Chhatrapati Pramilaraje Hospital (CPR Hospital)', 'Government Multi-Specialty', 'Hospital', 'Dasara Chowk, Near Town Hall Garden, Kolhapur, Maharashtra 416001', '', 'Kolhapur', 'Karvir', 'Kolhapur', 'Maharashtra', '416001'),
    ('Aster Aadhar Hospital', 'Multi-Specialty', 'Hospital', 'RS No. 628, B Ward, Shastri Nagar, Near KMT Workshop, Kolhapur, Maharashtra 416012', 'Shastri Nagar', 'Kolhapur', 'Karvir', 'Kolhapur', 'Maharashtra', '416012'),
    ('Apple Hospitals & Research Institute', 'Multi-Specialty', 'Hospital', '804/2, 805/2, Circuit House to Kadamwadi Road, Bhosalewadi, Kolhapur, Maharashtra 416003', 'Bhosalewadi', 'Kolhapur', 'Karvir', 'Kolhapur', 'Maharashtra', '416003'),
    ('Dr. D. Y. Patil Medical College, Hospital & Research Centre', 'Multi-Specialty', 'Hospital', 'Kadamwadi, Kolhapur, Maharashtra 416006', 'Kadamwadi', 'Kolhapur', 'Karvir', 'Kolhapur', 'Maharashtra', '416006'),
    ('Asian Multispeciality Hospital', 'Multi-Specialty', 'Hospital', 'CS No. 1436, B-2, Near Titan Showroom, Dasara Chowk, Kolhapur, Maharashtra 416002', '', 'Kolhapur', 'Karvir', 'Kolhapur', 'Maharashtra', '416002'),
    ('Joshi Hospital & Dialysis Centre', 'Multi-Specialty & Dialysis', 'Hospital', '23 Datta Colony, Tararani Chowk, Opposite Rajesh Motors, Kolhapur, Maharashtra 416003', 'Tararani Chowk', 'Kolhapur', 'Karvir', 'Kolhapur', 'Maharashtra', '416003'),
    ('Dr. J. J. Magdum Ayurvedic Medical College & Hospital', 'Ayurveda', 'Ayurveda', 'Shirol Road, Jaysingpur, Kolhapur, Maharashtra 416101', '', 'Jaysingpur', 'Shirol', 'Kolhapur', 'Maharashtra', '416101'),

    ('Dr. Ram Manohar Lohia Hospital', 'Government Multi-Specialty', 'Hospital', 'Baba Kharak Singh Marg, Connaught Place, New Delhi 110001', 'Connaught Place', 'New Delhi', 'New Delhi', 'New Delhi', 'Delhi', '110001'),
    ('Lady Hardinge Medical College & Smt. S. K. Hospital', 'Government Multi-Specialty & Maternity', 'Hospital', 'Shaheed Bhagat Singh Road, Connaught Place, New Delhi 110001', 'Connaught Place', 'New Delhi', 'New Delhi', 'New Delhi', 'Delhi', '110001'),
    ('All India Institute of Medical Sciences (AIIMS)', 'Government Multi-Specialty', 'Hospital', 'Ansari Nagar, New Delhi 110029', 'Ansari Nagar', 'New Delhi', 'New Delhi', 'South Delhi', 'Delhi', '110029'),
    ('Safdarjung Hospital', 'Government Multi-Specialty', 'Hospital', 'Ansari Nagar West, New Delhi 110029', 'Ansari Nagar', 'New Delhi', 'New Delhi', 'South Delhi', 'Delhi', '110029'),
    ('Max Super Speciality Hospital, Saket', 'Multi-Specialty', 'Hospital', '1, 2 Press Enclave Road, Saket, New Delhi 110017', 'Saket', 'New Delhi', 'New Delhi', 'South Delhi', 'Delhi', '110017'),
    ('Fortis Hospital, Vasant Kunj', 'Multi-Specialty', 'Hospital', 'Aruna Asaf Ali Marg, Vasant Kunj, New Delhi 110070', 'Vasant Kunj', 'New Delhi', 'New Delhi', 'South West Delhi', 'Delhi', '110070'),
    ('Indraprastha Apollo Hospital', 'Multi-Specialty', 'Hospital', 'Mathura Road, Sarita Vihar, New Delhi 110076', 'Sarita Vihar', 'New Delhi', 'New Delhi', 'South East Delhi', 'Delhi', '110076'),
    ('Guru Teg Bahadur Hospital', 'Government Multi-Specialty', 'Hospital', 'Dilshad Garden, Shahdara, Delhi 110095', 'Dilshad Garden', 'New Delhi', 'New Delhi', 'North East Delhi', 'Delhi', '110095'),
    ('Sir Ganga Ram Hospital', 'Multi-Specialty', 'Hospital', 'Rajinder Nagar, New Delhi 110060', 'Rajinder Nagar', 'New Delhi', 'New Delhi', 'Central Delhi', 'Delhi', '110060'),
    ('Ayurveda & Unani Tibbia College & Hospital', 'Ayurveda', 'Ayurveda', 'Ajmal Khan Road, Karol Bagh, New Delhi 110005', 'Karol Bagh', 'New Delhi', 'New Delhi', 'Central Delhi', 'Delhi', '110005'),
    ('Nehru Homeopathic Medical College & Hospital', 'Homeopathy', 'Homeopathy', 'B Block, Defence Colony, New Delhi 110024', 'Defence Colony', 'New Delhi', 'New Delhi', 'South Delhi', 'Delhi', '110024'),
    ('Maulana Azad Institute of Dental Sciences', 'Dentistry', 'Dentistry', 'Bahadur Shah Zafar Marg, New Delhi 110002', '', 'New Delhi', 'New Delhi', 'Central Delhi', 'Delhi', '110002'),

    ('Bowring and Lady Curzon Hospital', 'Government Multi-Specialty', 'Hospital', 'Shivajinagar, Bengaluru, Karnataka 560001', 'Shivajinagar', 'Bengaluru', 'Bengaluru', 'Bengaluru Urban', 'Karnataka', '560001'),
    ('Victoria Hospital', 'Government Multi-Specialty', 'Hospital', 'Fort, New Tharagupet, Bengaluru, Karnataka 560002', 'Fort', 'Bengaluru', 'Bengaluru', 'Bengaluru Urban', 'Karnataka', '560002'),
    ("St. John's Medical College Hospital", 'Multi-Specialty', 'Hospital', 'Sarjapur Road, Koramangala, Bengaluru, Karnataka 560034', 'Koramangala', 'Bengaluru', 'Bengaluru', 'Bengaluru Urban', 'Karnataka', '560034'),
    ('NIMHANS', 'Neurosciences & Mental Health', 'Allopathy', 'Hosur Road, Lakkasandra, Bengaluru, Karnataka 560029', 'Lakkasandra', 'Bengaluru', 'Bengaluru', 'Bengaluru Urban', 'Karnataka', '560029'),
    ('Jayadeva Institute of Cardiovascular Sciences & Research', 'Cardiology', 'Allopathy', 'Bannerghatta Road, Jayanagar, Bengaluru, Karnataka 560069', 'Jayanagar', 'Bengaluru', 'Bengaluru', 'Bengaluru Urban', 'Karnataka', '560069'),
    ('Manipal Hospital, Old Airport Road', 'Multi-Specialty', 'Hospital', '98 HAL Old Airport Road, Kodihalli, Bengaluru, Karnataka 560017', 'Kodihalli', 'Bengaluru', 'Bengaluru', 'Bengaluru Urban', 'Karnataka', '560017'),
    ('Narayana Institute of Cardiac Sciences', 'Cardiology', 'Allopathy', '258/A, Bommasandra Industrial Area, Anekal Taluk, Bengaluru, Karnataka 560099', 'Bommasandra', 'Bengaluru', 'Anekal', 'Bengaluru Urban', 'Karnataka', '560099'),
    ('Mazumdar Shaw Medical Center', 'Oncology & Multi-Specialty', 'Hospital', '258/A, Narayana Health City, Bommasandra, Bengaluru, Karnataka 560099', 'Bommasandra', 'Bengaluru', 'Anekal', 'Bengaluru Urban', 'Karnataka', '560099'),
    ('Government Dental College & Research Institute, Bengaluru', 'Dentistry', 'Dentistry', 'Fort, Victoria Hospital Campus, Bengaluru, Karnataka 560002', 'Fort', 'Bengaluru', 'Bengaluru', 'Bengaluru Urban', 'Karnataka', '560002'),
    ('Government Homeopathic Medical College & Hospital, Bengaluru', 'Homeopathy', 'Homeopathy', 'Palace Guttahalli, Bengaluru, Karnataka 560003', 'Palace Guttahalli', 'Bengaluru', 'Bengaluru', 'Bengaluru Urban', 'Karnataka', '560003'),

    ('Civil Hospital Ahmedabad', 'Government Multi-Specialty', 'Hospital', 'Asarwa, Ahmedabad, Gujarat 380016', 'Asarwa', 'Ahmedabad', 'Ahmedabad', 'Ahmedabad', 'Gujarat', '380016'),
    ('Sardar Vallabhbhai Patel Institute of Medical Sciences (SVP Hospital)', 'Government Multi-Specialty', 'Hospital', 'Ellisbridge, Ahmedabad, Gujarat 380006', 'Ellisbridge', 'Ahmedabad', 'Ahmedabad', 'Ahmedabad', 'Gujarat', '380006'),
    ('Sterling Hospitals, Gurukul', 'Multi-Specialty', 'Hospital', 'Gurukul Road, Memnagar, Ahmedabad, Gujarat 380052', 'Memnagar', 'Ahmedabad', 'Ahmedabad', 'Ahmedabad', 'Gujarat', '380052'),
    ('CIMS Hospital', 'Multi-Specialty', 'Hospital', 'Off Science City Road, Sola, Ahmedabad, Gujarat 380060', 'Sola', 'Ahmedabad', 'Ahmedabad', 'Ahmedabad', 'Gujarat', '380060'),
    ('Zydus Hospital', 'Multi-Specialty', 'Hospital', 'Zydus Hospital Road, Thaltej, Ahmedabad, Gujarat 380054', 'Thaltej', 'Ahmedabad', 'Ahmedabad', 'Ahmedabad', 'Gujarat', '380054'),
    ('HCG Cancer Centre, Ahmedabad', 'Oncology', 'Allopathy', 'Sola Science City Road, Ahmedabad, Gujarat 380060', 'Sola', 'Ahmedabad', 'Ahmedabad', 'Ahmedabad', 'Gujarat', '380060'),
    ('Shalby Hospitals, Vijay Cross Roads', 'Multi-Specialty', 'Hospital', 'Dr. Vikram Sarabhai Marg, Vijay Cross Roads, Navrangpura, Ahmedabad, Gujarat 380009', 'Navrangpura', 'Ahmedabad', 'Ahmedabad', 'Ahmedabad', 'Gujarat', '380009'),
    ('SAL Hospital & Medical Institute', 'Multi-Specialty', 'Hospital', 'Opposite Doordarshan Kendra, Drive-In Road, Thaltej, Ahmedabad, Gujarat 380054', 'Thaltej', 'Ahmedabad', 'Ahmedabad', 'Ahmedabad', 'Gujarat', '380054'),
    ('Government Dental College & Hospital, Ahmedabad', 'Dentistry', 'Dentistry', 'Asarwa, Ahmedabad, Gujarat 380016', 'Asarwa', 'Ahmedabad', 'Ahmedabad', 'Ahmedabad', 'Gujarat', '380016'),

    ('New Civil Hospital, Surat', 'Government Multi-Specialty', 'Hospital', 'Majura Gate, Surat, Gujarat 395002', 'Majura Gate', 'Surat', 'Surat', 'Surat', 'Gujarat', '395002'),
    ('SMIMER Hospital', 'Government Multi-Specialty', 'Hospital', 'Umarwada, Surat, Gujarat 395010', 'Umarwada', 'Surat', 'Surat', 'Surat', 'Gujarat', '395010'),
    ('Kiran Hospital', 'Multi-Specialty', 'Hospital', 'Katargam, Surat, Gujarat 395004', 'Katargam', 'Surat', 'Surat', 'Surat', 'Gujarat', '395004'),
    ('Apple Hospital', 'Multi-Specialty', 'Hospital', 'Ring Road, Udhna Darwaja, Surat, Gujarat 395002', 'Udhna Darwaja', 'Surat', 'Surat', 'Surat', 'Gujarat', '395002'),
    ('Sunshine Global Hospital', 'Multi-Specialty', 'Hospital', 'Near L.P. Savani School, Adajan, Surat, Gujarat 395009', 'Adajan', 'Surat', 'Surat', 'Surat', 'Gujarat', '395009'),
    ('BAPS Pramukh Swami Hospital', 'Multi-Specialty', 'Hospital', 'Adajan, Surat, Gujarat 395009', 'Adajan', 'Surat', 'Surat', 'Surat', 'Gujarat', '395009'),

    ('Sawai Man Singh (SMS) Hospital', 'Government Multi-Specialty', 'Hospital', 'Jawaharlal Nehru Marg, Jaipur, Rajasthan 302004', '', 'Jaipur', 'Jaipur', 'Jaipur', 'Rajasthan', '302004'),
    ('Fortis Escorts Hospital, Jaipur', 'Multi-Specialty', 'Hospital', 'Jawaharlal Nehru Marg, Malviya Nagar, Jaipur, Rajasthan 302017', 'Malviya Nagar', 'Jaipur', 'Jaipur', 'Jaipur', 'Rajasthan', '302017'),
    ('Narayana Multispeciality Hospital, Jaipur', 'Multi-Specialty', 'Hospital', 'Sector 16, Pratap Nagar, Sanganer, Jaipur, Rajasthan 302033', 'Pratap Nagar', 'Jaipur', 'Sanganer', 'Jaipur', 'Rajasthan', '302033'),
    ('Manipal Hospital, Jaipur', 'Multi-Specialty', 'Hospital', 'Sector 5, Vidhyadhar Nagar, Jaipur, Rajasthan 302023', 'Vidhyadhar Nagar', 'Jaipur', 'Jaipur', 'Jaipur', 'Rajasthan', '302023'),
    ('Metro Mas Hospital', 'Multi-Specialty', 'Hospital', 'Shipra Path, Mansarovar, Jaipur, Rajasthan 302020', 'Mansarovar', 'Jaipur', 'Jaipur', 'Jaipur', 'Rajasthan', '302020'),
    ('Santokba Durlabhji Memorial Hospital (SDMH)', 'Multi-Specialty', 'Hospital', 'Bhawani Singh Marg, Jaipur, Rajasthan 302001', '', 'Jaipur', 'Jaipur', 'Jaipur', 'Rajasthan', '302001'),
    ('National Institute of Ayurveda', 'Ayurveda', 'Ayurveda', 'Jorawar Singh Gate, Amer Road, Jaipur, Rajasthan 302002', '', 'Jaipur', 'Jaipur', 'Jaipur', 'Rajasthan', '302002'),

    ('Maharaja Yeshwantrao Hospital (MY Hospital)', 'Government Multi-Specialty', 'Hospital', 'MY Hospital Campus, Indore, Madhya Pradesh 452001', '', 'Indore', 'Indore', 'Indore', 'Madhya Pradesh', '452001'),
    ('Apollo Rajshree Hospital', 'Multi-Specialty', 'Hospital', 'Scheme No. 74-C, Vijay Nagar, Indore, Madhya Pradesh 452010', 'Vijay Nagar', 'Indore', 'Indore', 'Indore', 'Madhya Pradesh', '452010'),
    ('Bombay Hospital Indore', 'Multi-Specialty', 'Hospital', 'Ring Road, Scheme No. 94/95, Indore, Madhya Pradesh 452010', '', 'Indore', 'Indore', 'Indore', 'Madhya Pradesh', '452010'),
    ('Choithram Hospital & Research Centre', 'Multi-Specialty', 'Hospital', 'Manik Bagh Road, Indore, Madhya Pradesh 452014', '', 'Indore', 'Indore', 'Indore', 'Madhya Pradesh', '452014'),
    ('Gokuldas Hospital', 'Multi-Specialty', 'Hospital', '9/1, New Palasia, Indore, Madhya Pradesh 452001', 'New Palasia', 'Indore', 'Indore', 'Indore', 'Madhya Pradesh', '452001'),
    ('Index Medical College Hospital & Research Centre', 'Multi-Specialty', 'Hospital', 'Mangalia Sadak, Nemawar Road, Indore, Madhya Pradesh 452016', '', 'Indore', 'Indore', 'Indore', 'Madhya Pradesh', '452016'),

    ("King George's Medical University (KGMU)", 'Government Multi-Specialty', 'Hospital', 'Shah Mina Road, Chowk, Lucknow, Uttar Pradesh 226003', '', 'Lucknow', 'Lucknow', 'Lucknow', 'Uttar Pradesh', '226003'),
    ('Sanjay Gandhi Postgraduate Institute of Medical Sciences (SGPGIMS)', 'Government Super-Specialty', 'Hospital', 'Raebareli Road, Lucknow, Uttar Pradesh 226014', '', 'Lucknow', 'Lucknow', 'Lucknow', 'Uttar Pradesh', '226014'),
    ('Dr. Ram Manohar Lohia Institute of Medical Sciences', 'Government Multi-Specialty', 'Hospital', 'Vibhuti Khand, Gomti Nagar, Lucknow, Uttar Pradesh 226010', 'Gomti Nagar', 'Lucknow', 'Lucknow', 'Lucknow', 'Uttar Pradesh', '226010'),
    ('Medanta Hospital, Lucknow', 'Multi-Specialty', 'Hospital', 'Amar Shaheed Path, Golf City, Lucknow, Uttar Pradesh 226030', 'Golf City', 'Lucknow', 'Lucknow', 'Lucknow', 'Uttar Pradesh', '226030'),
    ('Sahara Hospital', 'Multi-Specialty', 'Hospital', 'Viraj Khand, Gomti Nagar, Lucknow, Uttar Pradesh 226010', 'Gomti Nagar', 'Lucknow', 'Lucknow', 'Lucknow', 'Uttar Pradesh', '226010'),
    ('State Ayurvedic College & Hospital, Lucknow', 'Ayurveda', 'Ayurveda', 'Khursheed Bagh, Lucknow, Uttar Pradesh 226003', '', 'Lucknow', 'Lucknow', 'Lucknow', 'Uttar Pradesh', '226003'),

    ('Sir Sunderlal Hospital, BHU', 'Government Multi-Specialty', 'Hospital', 'Institute of Medical Sciences, Banaras Hindu University, Varanasi, Uttar Pradesh 221005', '', 'Varanasi', 'Varanasi', 'Varanasi', 'Uttar Pradesh', '221005'),
    ('Heritage Hospitals', 'Multi-Specialty', 'Hospital', 'Lanka, Varanasi, Uttar Pradesh 221005', 'Lanka', 'Varanasi', 'Varanasi', 'Varanasi', 'Uttar Pradesh', '221005'),
    ('Apex Hospital, Varanasi', 'Multi-Specialty', 'Hospital', 'Maldahiya, Varanasi, Uttar Pradesh 221002', 'Maldahiya', 'Varanasi', 'Varanasi', 'Varanasi', 'Uttar Pradesh', '221002'),
    ('Galaxy Hospital', 'Multi-Specialty', 'Hospital', 'Tagore Town, Orderly Bazar, Varanasi, Uttar Pradesh 221002', 'Orderly Bazar', 'Varanasi', 'Varanasi', 'Varanasi', 'Uttar Pradesh', '221002'),

    ('Osmania General Hospital', 'Government Multi-Specialty', 'Hospital', 'Afzalgunj, Hyderabad, Telangana 500012', 'Afzalgunj', 'Hyderabad', 'Hyderabad', 'Hyderabad', 'Telangana', '500012'),
    ('Gandhi Hospital', 'Government Multi-Specialty', 'Hospital', 'Musheerabad, Secunderabad, Hyderabad, Telangana 500009', 'Musheerabad', 'Hyderabad', 'Hyderabad', 'Hyderabad', 'Telangana', '500009'),
    ("Nizam's Institute of Medical Sciences (NIMS)", 'Government Multi-Specialty', 'Hospital', 'Punjagutta, Hyderabad, Telangana 500082', 'Punjagutta', 'Hyderabad', 'Hyderabad', 'Hyderabad', 'Telangana', '500082'),
    ('Apollo Hospitals, Jubilee Hills', 'Multi-Specialty', 'Hospital', 'Road No. 72, Jubilee Hills, Hyderabad, Telangana 500033', 'Jubilee Hills', 'Hyderabad', 'Hyderabad', 'Hyderabad', 'Telangana', '500033'),
    ('KIMS Hospitals, Secunderabad', 'Multi-Specialty', 'Hospital', '1-8-31/1, Minister Road, Secunderabad, Hyderabad, Telangana 500003', 'Secunderabad', 'Hyderabad', 'Hyderabad', 'Hyderabad', 'Telangana', '500003'),
    ('CARE Hospitals, Banjara Hills', 'Multi-Specialty', 'Hospital', 'Road No. 1, Banjara Hills, Hyderabad, Telangana 500034', 'Banjara Hills', 'Hyderabad', 'Hyderabad', 'Hyderabad', 'Telangana', '500034'),
    ('Yashoda Hospitals, Somajiguda', 'Multi-Specialty', 'Hospital', 'Raj Bhavan Road, Somajiguda, Hyderabad, Telangana 500082', 'Somajiguda', 'Hyderabad', 'Hyderabad', 'Hyderabad', 'Telangana', '500082'),
    ('AIG Hospitals, Gachibowli', 'Gastroenterology', 'Allopathy', '1-66, Gachibowli, Hyderabad, Telangana 500032', 'Gachibowli', 'Hyderabad', 'Hyderabad', 'Hyderabad', 'Telangana', '500032'),
    ('Government Dental College & Hospital, Hyderabad', 'Dentistry', 'Dentistry', 'Afzalgunj, Hyderabad, Telangana 500012', 'Afzalgunj', 'Hyderabad', 'Hyderabad', 'Hyderabad', 'Telangana', '500012'),

    ('Rajiv Gandhi Government General Hospital', 'Government Multi-Specialty', 'Hospital', 'E.V.R. Periyar Salai, Park Town, Chennai, Tamil Nadu 600003', 'Park Town', 'Chennai', 'Chennai', 'Chennai', 'Tamil Nadu', '600003'),
    ('Government Stanley Medical College Hospital', 'Government Multi-Specialty', 'Hospital', 'Old Jail Road, Royapuram, Chennai, Tamil Nadu 600001', 'Royapuram', 'Chennai', 'Chennai', 'Chennai', 'Tamil Nadu', '600001'),
    ('Apollo Hospitals, Greams Road', 'Multi-Specialty', 'Hospital', '21 Greams Lane, off Greams Road, Thousand Lights, Chennai, Tamil Nadu 600006', 'Thousand Lights', 'Chennai', 'Chennai', 'Chennai', 'Tamil Nadu', '600006'),
    ('MIOT International', 'Multi-Specialty', 'Hospital', '4/112, Mount Poonamallee Road, Manapakkam, Chennai, Tamil Nadu 600089', 'Manapakkam', 'Chennai', 'Chennai', 'Chennai', 'Tamil Nadu', '600089'),
    ('Fortis Malar Hospital', 'Multi-Specialty', 'Hospital', '52, 1st Main Road, Gandhi Nagar, Adyar, Chennai, Tamil Nadu 600020', 'Adyar', 'Chennai', 'Chennai', 'Chennai', 'Tamil Nadu', '600020'),
    ('Kauvery Hospital, Alwarpet', 'Multi-Specialty', 'Hospital', '199, Luz Church Road, Alwarpet, Chennai, Tamil Nadu 600004', 'Alwarpet', 'Chennai', 'Chennai', 'Chennai', 'Tamil Nadu', '600004'),
    ('Sri Ramachandra Medical Centre', 'Multi-Specialty', 'Hospital', 'Porur, Chennai, Tamil Nadu 600116', 'Porur', 'Chennai', 'Chennai', 'Chennai', 'Tamil Nadu', '600116'),
    ('Cancer Institute (WIA), Adyar', 'Oncology', 'Allopathy', '38, Sardar Patel Road, Adyar, Chennai, Tamil Nadu 600020', 'Adyar', 'Chennai', 'Chennai', 'Chennai', 'Tamil Nadu', '600020'),
    ('SIMS Hospital, Vadapalani', 'Multi-Specialty', 'Hospital', '1 Jawaharlal Nehru Salai, 100 Feet Road, Vadapalani, Chennai, Tamil Nadu 600026', 'Vadapalani', 'Chennai', 'Chennai', 'Chennai', 'Tamil Nadu', '600026'),
    ('Tamil Nadu Government Dental College & Hospital', 'Dentistry', 'Dentistry', 'E.V.R. Periyar Salai, Park Town, Chennai, Tamil Nadu 600003', 'Park Town', 'Chennai', 'Chennai', 'Chennai', 'Tamil Nadu', '600003'),

    ('SSKM Hospital (IPGMER)', 'Government Multi-Specialty', 'Hospital', '244 AJC Bose Road, Kolkata, West Bengal 700020', '', 'Kolkata', 'Kolkata', 'Kolkata', 'West Bengal', '700020'),
    ('Medical College Kolkata', 'Government Multi-Specialty', 'Hospital', '88 College Street, Kolkata, West Bengal 700073', 'College Street', 'Kolkata', 'Kolkata', 'Kolkata', 'West Bengal', '700073'),
    ('Fortis Hospital, Anandapur', 'Multi-Specialty', 'Hospital', '730, Anandapur, E.M. Bypass Road, Kolkata, West Bengal 700107', 'Anandapur', 'Kolkata', 'Kolkata', 'Kolkata', 'West Bengal', '700107'),
    ('Apollo Multispeciality Hospitals, Kolkata', 'Multi-Specialty', 'Hospital', '58 Canal Circular Road, Kadapara, Phool Bagan, Kolkata, West Bengal 700054', 'Phool Bagan', 'Kolkata', 'Kolkata', 'Kolkata', 'West Bengal', '700054'),
    ('AMRI Hospital, Dhakuria', 'Multi-Specialty', 'Hospital', '97A, Southern Avenue, Dhakuria, Kolkata, West Bengal 700029', 'Dhakuria', 'Kolkata', 'Kolkata', 'Kolkata', 'West Bengal', '700029'),
    ('Belle Vue Clinic', 'Multi-Specialty', 'Hospital', '9 Dr. U.N. Brahmachari Street, Kolkata, West Bengal 700017', '', 'Kolkata', 'Kolkata', 'Kolkata', 'West Bengal', '700017'),
    ('Ruby General Hospital', 'Multi-Specialty', 'Hospital', 'Kasba Golpark, E.M. Bypass, Kolkata, West Bengal 700107', 'Kasba', 'Kolkata', 'Kolkata', 'Kolkata', 'West Bengal', '700107'),
    ('Calcutta Homeopathic Medical College & Hospital', 'Homeopathy', 'Homeopathy', '265 Bepin Behari Ganguly Street, Kolkata, West Bengal 700012', '', 'Kolkata', 'Kolkata', 'Kolkata', 'West Bengal', '700012'),
    ('Dr. R. Ahmed Dental College & Hospital', 'Dentistry', 'Dentistry', '114 AJC Bose Road, Kolkata, West Bengal 700014', '', 'Kolkata', 'Kolkata', 'Kolkata', 'West Bengal', '700014'),
]


SYSTEM_FILTER_VALUES = {
    'ALLOPATHY': {'ALLOPATHY', 'GENERAL', 'GENERAL CLINIC', 'HOSPITAL', 'MULTI SPECIALTY', 'MULTISPECIALTY'},
    'GENERAL': {'ALLOPATHY', 'GENERAL', 'GENERAL CLINIC', 'HOSPITAL'},
    'HOSPITAL': {'HOSPITAL', 'MULTI SPECIALTY', 'MULTISPECIALTY'},
    'MULTI SPECIALTY': {'HOSPITAL', 'MULTI SPECIALTY', 'MULTISPECIALTY'},
    'AYURVEDA': {'AYURVEDA'},
    'HOMEOPATHY': {'HOMEOPATHY', 'HOMOEOPATHY'},
    'DENTAL': {'DENTISTRY', 'DENTAL'},
    'DENTISTRY': {'DENTISTRY', 'DENTAL'},
}

SEARCH_SYNONYMS = {
    'allopathy': ('allopath', 'general', 'hospital', 'multi'),
    'ayurveda': ('ayurved',),
    'ayurvedic': ('ayurved',),
    'cancer': ('onco', 'cancer', 'tumour', 'tumor'),
    'cardiac': ('cardi', 'heart'),
    'cardiology': ('cardi', 'heart'),
    'cardiologist': ('cardi', 'heart'),
    'child': ('pediatr', 'paediatr', 'child'),
    'children': ('pediatr', 'paediatr', 'child'),
    'dental': ('dent',),
    'dentist': ('dent',),
    'dentistry': ('dent',),
    'dermatologist': ('dermat', 'skin'),
    'dermatology': ('dermat', 'skin'),
    'diabetes': ('diabet', 'endocrin'),
    'diabetologist': ('diabet', 'endocrin'),
    'diagnostic': ('diagnos', 'imaging', 'pathology', 'radiology'),
    'diagnostics': ('diagnos', 'imaging', 'pathology', 'radiology'),
    'ent': ('ent', 'ear nose throat', 'otolaryng'),
    'eye': ('ophthalm', 'eye'),
    'fertility': ('fertility', 'ivf', 'reproductive'),
    'gastroenterology': ('gastro', 'gastroenterolog'),
    'general': ('general', 'allopath', 'multi', 'hospital', 'physician'),
    'gynaecologist': ('gynec', 'gynaec', 'obstetric', 'maternity'),
    'gynaecology': ('gynec', 'gynaec', 'obstetric', 'maternity'),
    'gynecologist': ('gynec', 'gynaec', 'obstetric', 'maternity'),
    'gynecology': ('gynec', 'gynaec', 'obstetric', 'maternity'),
    'heart': ('cardi', 'heart'),
    'homeopathic': ('homeopath', 'homoeopath'),
    'homeopathy': ('homeopath', 'homoeopath'),
    'hospital': ('hospital', 'hospital'),
    'ivf': ('ivf', 'fertility'),
    'kidney': ('nephro', 'kidney', 'dialysis', 'urolog'),
    'maternity': ('maternity', 'obstetric', 'gynec', 'gynaec'),
    'mental': ('mental', 'psychiatr', 'nimhans'),
    'multi': ('multi', 'hospital'),
    'multispeciality': ('multi', 'hospital'),
    'multispecialty': ('multi', 'hospital'),
    'nephrology': ('nephro', 'kidney', 'dialysis'),
    'neurologist': ('neuro', 'brain'),
    'neurology': ('neuro', 'brain'),
    'neurosciences': ('neuro', 'brain'),
    'oncology': ('onco', 'cancer'),
    'ophthalmologist': ('ophthalm', 'eye'),
    'ophthalmology': ('ophthalm', 'eye'),
    'orthopaedic': ('orthop', 'bone', 'joint'),
    'orthopaedics': ('orthop', 'bone', 'joint'),
    'orthopedic': ('orthop', 'bone', 'joint'),
    'orthopedics': ('orthop', 'bone', 'joint'),
    'paediatric': ('pediatr', 'paediatr', 'child'),
    'paediatrician': ('pediatr', 'paediatr', 'child'),
    'paediatrics': ('pediatr', 'paediatr', 'child'),
    'pediatric': ('pediatr', 'paediatr', 'child'),
    'pediatrician': ('pediatr', 'paediatr', 'child'),
    'pediatrics': ('pediatr', 'paediatr', 'child'),
    'physician': ('physician', 'general', 'medicine'),
    'speciality': ('specialty', 'speciality', 'multi', 'hospital'),
    'specialty': ('specialty', 'speciality', 'multi', 'hospital'),
    'skin': ('dermat', 'skin'),
    'women': ('women', 'maternity', 'gynec', 'gynaec', 'obstetric'),
}

SEARCH_STOP_WORDS = {
    'clinic', 'clinics', 'nearby', 'near', 'me', 'doctor', 'doctors',
    'in', 'my', 'area', 'location', 'best', 'top',
}


def normalize_directory_text(value):
    cleaned = re.sub(r'[\W_]+', ' ', str(value or '').casefold())
    return ' '.join(cleaned.split())


def _canonical_place(value):
    normalized = normalize_directory_text(value)
    alias = PLACE_ALIASES.get(normalized)
    return normalize_directory_text(alias or normalized)


def _unique_texts(*values):
    parts = []
    seen = set()
    for value in values:
        text = str(value or '').strip()
        key = normalize_directory_text(text)
        if text and key not in seen:
            seen.add(key)
            parts.append(text)
    return parts


def build_google_maps_url(name, *location_parts):
    query = ', '.join(_unique_texts(name, *location_parts))
    return f'{GOOGLE_MAPS_SEARCH_URL}{quote_plus(query)}'


def _claim_prefill(*, clinic_name, address, area, taluka, district, state, pincode, google_maps_url):
    return {
        'clinic_name': clinic_name,
        'address': address,
        'area': area,
        'city': area,
        'taluka': taluka,
        'district': district,
        'state': state,
        'pincode': pincode,
        'google_maps_url': google_maps_url,
    }


def _catalog_card(raw, index):
    name, specialty, medical_system, address, locality, city, taluka, district, state, pincode = raw
    maps_url = build_google_maps_url(name, address, city, state)
    return {
        'osm_id': f'catalog-{index + 1}',
        'name': name,
        'specialty': specialty,
        'address': address,
        'city': city,
        'taluka': taluka,
        'district': district,
        'state': state,
        'pincode': pincode,
        'medical_system': medical_system,
        'google_maps_url': maps_url,
        'verified': False,
        'source': 'catalog',
        'claim_url': CLINIC_CLAIM_PATH,
        'claim_prefill': _claim_prefill(
            clinic_name=name,
            address=address,
            area=city,
            taluka=taluka,
            district=district,
            state=state,
            pincode=pincode,
            google_maps_url=maps_url,
        ),
    }


INDIA_CLINICS_CATALOG = tuple(
    _catalog_card(raw, index) for index, raw in enumerate(_RAW_CLINICS)
)
_CATALOG_LOCALITY_BY_ID = {
    card['osm_id']: raw[4]
    for card, raw in zip(INDIA_CLINICS_CATALOG, _RAW_CLINICS)
}
_CATALOG_SEARCH_TEXT_BY_ID = {
    card['osm_id']: normalize_directory_text(
        ' '.join((
            card['name'],
            card['specialty'],
            card['medical_system'],
            card['address'],
            card['city'],
            card['taluka'],
            card['district'],
            card['state'],
            card['pincode'],
            _CATALOG_LOCALITY_BY_ID.get(card['osm_id'], ''),
        ))
    )
    for card in INDIA_CLINICS_CATALOG
}


def pincode_prefix_fallback(pincode):
    digits = re.sub(r'\D', '', str(pincode or ''))
    if len(digits) < 2:
        return {}
    if len(digits) >= 3 and digits[:3] in PINCODE_PREFIX_FALLBACKS:
        return dict(PINCODE_PREFIX_FALLBACKS[digits[:3]])
    state = PINCODE_STATE_FALLBACKS.get(digits[:2])
    if not state:
        return {}
    return {
        'area': '',
        'taluka': '',
        'district': '',
        'state': state,
    }


def catalog_place_records():
    records = []
    seen = set()
    for raw in _RAW_CLINICS:
        city, district, state = raw[5], raw[7], raw[8]
        taluka = 'Malegaon' if city == 'Malegaon' else ''
        key = (
            normalize_directory_text(city),
            normalize_directory_text(taluka),
            normalize_directory_text(district),
            normalize_directory_text(state),
        )
        if key in seen:
            continue
        seen.add(key)
        records.append(
            {
                'city': city,
                'taluka': taluka,
                'district': district,
                'state': state,
            }
        )
    return records


def _scoped_catalog_entries(*, state='', district=''):
    state_key = normalize_directory_text(state)
    district_key = normalize_directory_text(district)
    entries = []
    for card in INDIA_CLINICS_CATALOG:
        if state_key and normalize_directory_text(card['state']) != state_key:
            continue
        if district_key and normalize_directory_text(card['district']) != district_key:
            continue
        entries.append(card)
    return entries


def catalog_clinics_for_location(*, state='', district='', taluka='', city='', pincode='', limit=None):
    area_key = _canonical_place(city)
    taluka_key = _canonical_place(taluka)
    district_key = normalize_directory_text(district)
    state_key = normalize_directory_text(state)
    pin_key = re.sub(r'\D', '', str(pincode or ''))[:6] if pincode else ''

    state_entries = _scoped_catalog_entries(state=state, district='')
    district_entries = _scoped_catalog_entries(
        state=state,
        district=district,
    )

    def entry_city_key(entry):
        return _canonical_place(entry['city'])

    def entry_taluka_key(entry):
        return _canonical_place(entry['taluka'])

    matched_cities = set()
    if area_key:
        for entry in state_entries:
            if (
                entry_city_key(entry) == area_key
                or entry_taluka_key(entry) == area_key
                or _canonical_place(_CATALOG_LOCALITY_BY_ID.get(entry['osm_id'], '')) == area_key
            ):
                matched_cities.add(entry_city_key(entry))
    if not matched_cities and taluka_key:
        for entry in state_entries:
            if entry_taluka_key(entry) == taluka_key or entry_city_key(entry) == taluka_key:
                matched_cities.add(entry_city_key(entry))
    if matched_cities:
        selected = [entry for entry in state_entries if entry_city_key(entry) in matched_cities]
    else:
        selected = []
        if pin_key:
            selected = [entry for entry in state_entries if entry['pincode'] == pin_key]
        if not selected and district_key:
            selected = list(district_entries)
        if not selected and state_key:
            selected = list(state_entries)

    if limit is not None:
        selected = selected[:limit]
    return [dict(entry) for entry in selected]


def _aliases_for_token(token):
    aliases = SEARCH_SYNONYMS.get(token, ())
    return (token, *aliases)


def clinic_matches_directory_filters(card, *, search='', system=''):
    raw_system = str(system or '').strip().upper()
    if raw_system and raw_system != 'ALL':
        allowed = SYSTEM_FILTER_VALUES.get(raw_system, {raw_system})
        card_system = str(card.get('medical_system') or '').strip().upper()
        normalized_card_system = normalize_directory_text(card_system).upper()
        if card_system not in allowed and normalized_card_system not in allowed:
            return False

    tokens = [
        token.strip('.,;:()[]{}')
        for token in str(search or '').casefold().split()
        if token.strip('.,;:()[]{}')
    ]
    if not tokens:
        return True
    candidate_tokens = [
        token for token in tokens
        if token not in SEARCH_STOP_WORDS and not re.fullmatch(r'\d{6}', token)
    ]
    effective_tokens = candidate_tokens or tokens
    haystack = _CATALOG_SEARCH_TEXT_BY_ID.get(card.get('osm_id'))
    if haystack is None:
        haystack = normalize_directory_text(
            ' '.join(
                str(card.get(field) or '')
                for field in (
                    'name',
                    'specialty',
                    'medical_system',
                    'address',
                    'city',
                    'taluka',
                    'district',
                    'state',
                    'pincode',
                )
            )
        )
    for token in effective_tokens:
        matched = False
        for alias in _aliases_for_token(token):
            normalized_alias = normalize_directory_text(alias)
            if normalized_alias and re.search(
                rf'(?<![a-z0-9]){re.escape(normalized_alias)}',
                haystack,
            ):
                matched = True
                break
        if not matched:
            return False
    return True


def search_catalog_clinics(*, search='', system='', limit=50):
    results = []
    for entry in INDIA_CLINICS_CATALOG:
        if clinic_matches_directory_filters(entry, search=search, system=system):
            results.append(dict(entry))
            if limit is not None and len(results) >= limit:
                break
    return results
