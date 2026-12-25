export type SelectedLocation = {
  state: string
  district: string
  taluka: string
  city: string
  lat?: number | null
  lon?: number | null
}

export type IndiaStateOrUnionTerritory = {
  name: string
  type: 'State' | 'Union Territory'
  districts: string[]
  talukasByDistrict?: Record<string, string[]>
}

export const SELECTED_LOCATION_STORAGE_KEY = 'gravix_selected_location'
export const LOCATION_CHANGE_EVENT = 'gravix:selected-location-change'

export const DEFAULT_SELECTED_LOCATION: SelectedLocation = {
  state: 'Maharashtra',
  district: 'Nashik',
  taluka: 'Malegaon',
  city: 'Malegaon',
}

export const INDIA_STATES_AND_UTS: IndiaStateOrUnionTerritory[] = [
  {
    name: 'Andhra Pradesh',
    type: 'State',
    districts: ['Anantapur', 'Chittoor', 'East Godavari', 'Guntur', 'Krishna', 'Kurnool', 'Nellore', 'Prakasam', 'Srikakulam', 'Visakhapatnam', 'Vizianagaram', 'West Godavari', 'YSR Kadapa'],
  },
  {
    name: 'Arunachal Pradesh',
    type: 'State',
    districts: ['Changlang', 'East Kameng', 'East Siang', 'Itanagar Capital Complex', 'Lohit', 'Lower Subansiri', 'Namsai', 'Papum Pare', 'Tawang', 'Tirap', 'Upper Subansiri', 'West Kameng', 'West Siang'],
  },
  {
    name: 'Assam',
    type: 'State',
    districts: ['Baksa', 'Barpeta', 'Bongaigaon', 'Cachar', 'Darrang', 'Dibrugarh', 'Dima Hasao', 'Goalpara', 'Golaghat', 'Jorhat', 'Kamrup', 'Kamrup Metropolitan', 'Karbi Anglong', 'Karimganj', 'Kokrajhar', 'Lakhimpur', 'Morigaon', 'Nagaon', 'Nalbari', 'Sivasagar', 'Sonitpur', 'Tinsukia', 'Udalguri'],
  },
  {
    name: 'Bihar',
    type: 'State',
    districts: ['Araria', 'Begusarai', 'Bhagalpur', 'Bhojpur', 'Darbhanga', 'Gaya', 'Gopalganj', 'Muzaffarpur', 'Nalanda', 'Patna', 'Purnia', 'Rohtas', 'Samastipur', 'Saran', 'Sitamarhi', 'Siwan', 'Vaishali'],
  },
  {
    name: 'Chhattisgarh',
    type: 'State',
    districts: ['Balod', 'Bastar', 'Bilaspur', 'Dhamtari', 'Durg', 'Janjgir-Champa', 'Kanker', 'Korba', 'Raigarh', 'Raipur', 'Rajnandgaon', 'Surguja'],
  },
  {
    name: 'Goa',
    type: 'State',
    districts: ['North Goa', 'South Goa'],
  },
  {
    name: 'Gujarat',
    type: 'State',
    districts: ['Ahmedabad', 'Anand', 'Bharuch', 'Bhavnagar', 'Gandhinagar', 'Jamnagar', 'Junagadh', 'Kheda', 'Kutch', 'Mehsana', 'Morbi', 'Navsari', 'Panchmahal', 'Patan', 'Porbandar', 'Rajkot', 'Sabarkantha', 'Surat', 'Surendranagar', 'Vadodara', 'Valsad'],
  },
  {
    name: 'Haryana',
    type: 'State',
    districts: ['Ambala', 'Bhiwani', 'Faridabad', 'Fatehabad', 'Gurugram', 'Hisar', 'Jhajjar', 'Jind', 'Kaithal', 'Karnal', 'Kurukshetra', 'Mahendragarh', 'Nuh', 'Palwal', 'Panchkula', 'Panipat', 'Rewari', 'Rohtak', 'Sirsa', 'Sonipat', 'Yamunanagar'],
  },
  {
    name: 'Himachal Pradesh',
    type: 'State',
    districts: ['Bilaspur', 'Chamba', 'Hamirpur', 'Kangra', 'Kinnaur', 'Kullu', 'Lahaul and Spiti', 'Mandi', 'Shimla', 'Sirmaur', 'Solan', 'Una'],
  },
  {
    name: 'Jharkhand',
    type: 'State',
    districts: ['Bokaro', 'Chatra', 'Deoghar', 'Dhanbad', 'Dumka', 'East Singhbhum', 'Giridih', 'Godda', 'Gumla', 'Hazaribagh', 'Khunti', 'Koderma', 'Latehar', 'Pakur', 'Palamu', 'Ramgarh', 'Ranchi', 'Sahibganj', 'Seraikela Kharsawan', 'Simdega', 'West Singhbhum'],
  },
  {
    name: 'Karnataka',
    type: 'State',
    districts: ['Bagalkot', 'Ballari', 'Belagavi', 'Bengaluru Rural', 'Bengaluru Urban', 'Bidar', 'Chamarajanagar', 'Chikkaballapur', 'Chikkamagaluru', 'Chitradurga', 'Dakshina Kannada', 'Davanagere', 'Dharwad', 'Gadag', 'Hassan', 'Haveri', 'Kalaburagi', 'Kodagu', 'Kolar', 'Koppal', 'Mandya', 'Mysuru', 'Raichur', 'Ramanagara', 'Shivamogga', 'Tumakuru', 'Udupi', 'Uttara Kannada', 'Vijayapura', 'Yadgir'],
  },
  {
    name: 'Kerala',
    type: 'State',
    districts: ['Alappuzha', 'Ernakulam', 'Idukki', 'Kannur', 'Kasaragod', 'Kollam', 'Kottayam', 'Kozhikode', 'Malappuram', 'Palakkad', 'Pathanamthitta', 'Thiruvananthapuram', 'Thrissur', 'Wayanad'],
  },
  {
    name: 'Madhya Pradesh',
    type: 'State',
    districts: ['Balaghat', 'Betul', 'Bhind', 'Bhopal', 'Chhatarpur', 'Chhindwara', 'Dewas', 'Dhar', 'Gwalior', 'Hoshangabad', 'Indore', 'Jabalpur', 'Mandsaur', 'Morena', 'Narmadapuram', 'Ratlam', 'Rewa', 'Sagar', 'Satna', 'Sehore', 'Shivpuri', 'Singrauli', 'Ujjain', 'Vidisha'],
  },
  {
    name: 'Maharashtra',
    type: 'State',
    districts: ['Ahmednagar', 'Akola', 'Amravati', 'Beed', 'Bhandara', 'Buldhana', 'Chandrapur', 'Chhatrapati Sambhajinagar', 'Dhule', 'Gadchiroli', 'Gondia', 'Hingoli', 'Jalgaon', 'Jalna', 'Kolhapur', 'Latur', 'Mumbai', 'Mumbai City', 'Mumbai Suburban', 'Nagpur', 'Nanded', 'Nandurbar', 'Nashik', 'Palghar', 'Parbhani', 'Pune', 'Raigad', 'Ratnagiri', 'Sangli', 'Satara', 'Sindhudurg', 'Solapur', 'Thane', 'Wardha', 'Washim', 'Yavatmal'],
    talukasByDistrict: {
      Nashik: ['Nashik', 'Malegaon', 'Satana', 'Nandgaon', 'Manmad', 'Yeola', 'Niphad', 'Dindori', 'Igatpuri', 'Trimbak', 'Sinnar', 'Chandwad', 'Deola', 'Kalwan', 'Surgana', 'Peint', 'Baglan'],
      Pune: ['Haveli', 'Pune City', 'Pimpri-Chinchwad', 'Mulshi', 'Mawal', 'Khed', 'Junnar', 'Ambegaon', 'Shirur', 'Daund', 'Baramati', 'Indapur', 'Purandar', 'Velhe', 'Bhor'],
      Mumbai: ['Mumbai', 'Kurla', 'Andheri', 'Borivali', 'Bandra', 'Dadar', 'Colaba', 'Malad', 'Goregaon', 'Chembur'],
      'Mumbai City': ['Colaba', 'Fort', 'Dadar', 'Byculla', 'Worli', 'Malabar Hill'],
      'Mumbai Suburban': ['Kurla', 'Andheri', 'Borivali', 'Bandra', 'Malad', 'Goregaon', 'Mulund', 'Bhandup'],
      'Chhatrapati Sambhajinagar': ['Chhatrapati Sambhajinagar', 'Gangapur', 'Paithan', 'Vaijapur', 'Khuldabad', 'Sillod', 'Soegaon', 'Kannad', 'Phulambri'],
      Nagpur: ['Nagpur', 'Nagpur Rural', 'Kamptee', 'Hingna', 'Umred', 'Kalmeshwar', 'Katol', 'Narkhed', 'Parseoni', 'Ramtek', 'Savner', 'Mouda', 'Bhiwapur', 'Kuhi'],
      Thane: ['Thane', 'Kalyan', 'Dombivli', 'Ulhasnagar', 'Ambernath', 'Bhiwandi', 'Murbad', 'Shahapur'],
      'Raigad': ['Alibag', 'Panvel', 'Karjat', 'Khalapur', 'Pen', 'Mangaon', 'Mahad', 'Roha', 'Uran'],
      Ahmednagar: ['Ahmednagar', 'Shirdi', 'Sangamner', 'Kopargaon', 'Rahata', 'Shrirampur', 'Newasa', 'Parner', 'Pathardi', 'Karjat'],
      Kolhapur: ['Kolhapur', 'Ichalkaranji', 'Hatkanangle', 'Shirol', 'Kagal', 'Gadhinglaj', 'Panhala', 'Radhanagari'],
      Satara: ['Satara', 'Karad', 'Wai', 'Mahabaleshwar', 'Patan', 'Koregaon', 'Phaltan', 'Maan'],
      Solapur: ['Solapur', 'Pandharpur', 'Barshi', 'Akkalkot', 'Karmala', 'Madha', 'Malshiras', 'Sangola'],
      Aurangabad: ['Chhatrapati Sambhajinagar', 'Gangapur', 'Paithan', 'Vaijapur'],
    },
  },
  {
    name: 'Manipur',
    type: 'State',
    districts: ['Bishnupur', 'Chandel', 'Churachandpur', 'Imphal East', 'Imphal West', 'Senapati', 'Tamenglong', 'Thoubal', 'Ukhrul'],
  },
  {
    name: 'Meghalaya',
    type: 'State',
    districts: ['East Garo Hills', 'East Jaintia Hills', 'East Khasi Hills', 'North Garo Hills', 'South Garo Hills', 'South West Garo Hills', 'South West Khasi Hills', 'West Garo Hills', 'West Jaintia Hills', 'West Khasi Hills'],
  },
  {
    name: 'Mizoram',
    type: 'State',
    districts: ['Aizawl', 'Champhai', 'Hnahthial', 'Khawzawl', 'Kolasib', 'Lawngtlai', 'Lunglei', 'Mamit', 'Saiha', 'Serchhip'],
  },
  {
    name: 'Nagaland',
    type: 'State',
    districts: ['Dimapur', 'Kiphire', 'Kohima', 'Longleng', 'Mokokchung', 'Mon', 'Peren', 'Phek', 'Tuensang', 'Wokha', 'Zunheboto'],
  },
  {
    name: 'Odisha',
    type: 'State',
    districts: ['Angul', 'Balangir', 'Balasore', 'Bargarh', 'Bhadrak', 'Boudh', 'Cuttack', 'Deogarh', 'Dhenkanal', 'Gajapati', 'Ganjam', 'Jagatsinghpur', 'Jajpur', 'Jharsuguda', 'Kalahandi', 'Kandhamal', 'Kendrapara', 'Keonjhar', 'Khordha', 'Koraput', 'Malkangiri', 'Mayurbhanj', 'Nabarangpur', 'Nayagarh', 'Nuapada', 'Puri', 'Rayagada', 'Sambalpur', 'Subarnapur', 'Sundargarh'],
  },
  {
    name: 'Punjab',
    type: 'State',
    districts: ['Amritsar', 'Barnala', 'Bathinda', 'Faridkot', 'Fatehgarh Sahib', 'Fazilka', 'Ferozepur', 'Gurdaspur', 'Hoshiarpur', 'Jalandhar', 'Kapurthala', 'Ludhiana', 'Mansa', 'Moga', 'Mohali', 'Muktsar', 'Pathankot', 'Patiala', 'Rupnagar', 'Sangrur', 'Shahid Bhagat Singh Nagar', 'Tarn Taran'],
  },
  {
    name: 'Rajasthan',
    type: 'State',
    districts: ['Ajmer', 'Alwar', 'Banswara', 'Baran', 'Barmer', 'Bharatpur', 'Bhilwara', 'Bikaner', 'Bundi', 'Chittorgarh', 'Churu', 'Dausa', 'Dholpur', 'Dungarpur', 'Hanumangarh', 'Jaipur', 'Jaisalmer', 'Jalore', 'Jhalawar', 'Jhunjhunu', 'Jodhpur', 'Karauli', 'Kota', 'Nagaur', 'Pali', 'Pratapgarh', 'Rajsamand', 'Sawai Madhopur', 'Sikar', 'Sirohi', 'Sri Ganganagar', 'Tonk', 'Udaipur'],
  },
  {
    name: 'Sikkim',
    type: 'State',
    districts: ['East Sikkim', 'North Sikkim', 'Pakyong', 'Soreng', 'South Sikkim', 'West Sikkim'],
  },
  {
    name: 'Tamil Nadu',
    type: 'State',
    districts: ['Ariyalur', 'Chengalpattu', 'Chennai', 'Coimbatore', 'Cuddalore', 'Dharmapuri', 'Dindigul', 'Erode', 'Kallakurichi', 'Kancheepuram', 'Kanniyakumari', 'Karur', 'Krishnagiri', 'Madurai', 'Mayiladuthurai', 'Nagapattinam', 'Namakkal', 'Nilgiris', 'Perambalur', 'Pudukkottai', 'Ramanathapuram', 'Ranipet', 'Salem', 'Sivaganga', 'Tenkasi', 'Thanjavur', 'Theni', 'Thoothukudi', 'Tiruchirappalli', 'Tirunelveli', 'Tirupathur', 'Tiruppur', 'Tiruvallur', 'Tiruvannamalai', 'Tiruvarur', 'Vellore', 'Viluppuram', 'Virudhunagar'],
  },
  {
    name: 'Telangana',
    type: 'State',
    districts: ['Adilabad', 'Bhadradri Kothagudem', 'Hanamkonda', 'Hyderabad', 'Jagtial', 'Jangaon', 'Jayashankar Bhupalpally', 'Jogulamba Gadwal', 'Kamareddy', 'Karimnagar', 'Khammam', 'Kumuram Bheem', 'Mahabubabad', 'Mahabubnagar', 'Mancherial', 'Medak', 'Medchal-Malkajgiri', 'Mulugu', 'Nagarkurnool', 'Nalgonda', 'Narayanpet', 'Nirmal', 'Nizamabad', 'Peddapalli', 'Rajanna Sircilla', 'Rangareddy', 'Sangareddy', 'Siddipet', 'Suryapet', 'Vikarabad', 'Wanaparthy', 'Warangal', 'Yadadri Bhuvanagiri'],
  },
  {
    name: 'Tripura',
    type: 'State',
    districts: ['Dhalai', 'Gomati', 'Khowai', 'North Tripura', 'Sepahijala', 'South Tripura', 'Unakoti', 'West Tripura'],
  },
  {
    name: 'Uttar Pradesh',
    type: 'State',
    districts: ['Agra', 'Aligarh', 'Allahabad', 'Ambedkar Nagar', 'Amethi', 'Amroha', 'Auraiya', 'Ayodhya', 'Azamgarh', 'Baghpat', 'Bahraich', 'Ballia', 'Balrampur', 'Banda', 'Barabanki', 'Bareilly', 'Basti', 'Bhadohi', 'Bijnor', 'Budaun', 'Bulandshahr', 'Chandauli', 'Chitrakoot', 'Deoria', 'Etah', 'Etawah', 'Farrukhabad', 'Fatehpur', 'Firozabad', 'Gautam Buddha Nagar', 'Ghaziabad', 'Ghazipur', 'Gonda', 'Gorakhpur', 'Hamirpur', 'Hapur', 'Hardoi', 'Hathras', 'Jalaun', 'Jaunpur', 'Jhansi', 'Kannauj', 'Kanpur Dehat', 'Kanpur Nagar', 'Kasganj', 'Kaushambi', 'Kheri', 'Kushinagar', 'Lalitpur', 'Lucknow', 'Maharajganj', 'Mahoba', 'Mainpuri', 'Mathura', 'Mau', 'Meerut', 'Mirzapur', 'Moradabad', 'Muzaffarnagar', 'Pilibhit', 'Pratapgarh', 'Prayagraj', 'Raebareli', 'Rampur', 'Saharanpur', 'Sambhal', 'Sant Kabir Nagar', 'Shahjahanpur', 'Shamli', 'Shravasti', 'Siddharthnagar', 'Sitapur', 'Sonbhadra', 'Sultanpur', 'Unnao', 'Varanasi'],
  },
  {
    name: 'Uttarakhand',
    type: 'State',
    districts: ['Almora', 'Bageshwar', 'Chamoli', 'Champawat', 'Dehradun', 'Haridwar', 'Nainital', 'Pauri Garhwal', 'Pithoragarh', 'Rudraprayag', 'Tehri Garhwal', 'Udham Singh Nagar', 'Uttarkashi'],
  },
  {
    name: 'West Bengal',
    type: 'State',
    districts: ['Alipurduar', 'Bankura', 'Birbhum', 'Cooch Behar', 'Dakshin Dinajpur', 'Darjeeling', 'Hooghly', 'Howrah', 'Jalpaiguri', 'Jhargram', 'Kalimpong', 'Kolkata', 'Malda', 'Murshidabad', 'Nadia', 'North 24 Parganas', 'Paschim Bardhaman', 'Paschim Medinipur', 'Purba Bardhaman', 'Purba Medinipur', 'Purulia', 'South 24 Parganas', 'Uttar Dinajpur'],
  },
  {
    name: 'Andaman and Nicobar Islands',
    type: 'Union Territory',
    districts: ['Nicobar', 'North and Middle Andaman', 'South Andaman'],
  },
  {
    name: 'Chandigarh',
    type: 'Union Territory',
    districts: ['Chandigarh'],
  },
  {
    name: 'Dadra and Nagar Haveli and Daman and Diu',
    type: 'Union Territory',
    districts: ['Dadra and Nagar Haveli', 'Daman', 'Diu'],
  },
  {
    name: 'Delhi',
    type: 'Union Territory',
    districts: ['Central Delhi', 'East Delhi', 'New Delhi', 'North Delhi', 'North East Delhi', 'North West Delhi', 'Shahdara', 'South Delhi', 'South East Delhi', 'South West Delhi', 'West Delhi'],
  },
  {
    name: 'Jammu and Kashmir',
    type: 'Union Territory',
    districts: ['Anantnag', 'Bandipora', 'Baramulla', 'Budgam', 'Doda', 'Ganderbal', 'Jammu', 'Kathua', 'Kishtwar', 'Kulgam', 'Kupwara', 'Poonch', 'Pulwama', 'Rajouri', 'Ramban', 'Reasi', 'Samba', 'Shopian', 'Srinagar', 'Udhampur'],
  },
  {
    name: 'Ladakh',
    type: 'Union Territory',
    districts: ['Kargil', 'Leh'],
  },
  {
    name: 'Lakshadweep',
    type: 'Union Territory',
    districts: ['Lakshadweep'],
  },
  {
    name: 'Puducherry',
    type: 'Union Territory',
    districts: ['Karaikal', 'Mahe', 'Puducherry', 'Yanam'],
  },
]

const CITY_SUGGESTIONS: Record<string, string[]> = {
  'Maharashtra|Nashik|Malegaon': ['Malegaon', 'Malegaon Camp'],
  'Maharashtra|Nashik|Satana': ['Satana'],
  'Maharashtra|Nashik|Nashik': ['Nashik', 'Nashik Road', 'Deolali'],
  'Maharashtra|Pune|Haveli': ['Pune', 'Pimpri-Chinchwad', 'Hadapsar', 'Wagholi', 'Undri', 'Kharadi'],
  'Maharashtra|Pune|Pune City': ['Pune', 'Shivajinagar', 'Kothrud', 'Baner'],
  'Maharashtra|Mumbai|Mumbai': ['Mumbai', 'Andheri', 'Bandra', 'Borivali', 'Dadar'],
  'Maharashtra|Mumbai City|Dadar': ['Dadar', 'Mumbai'],
  'Maharashtra|Mumbai Suburban|Andheri': ['Andheri', 'Mumbai'],
  'Maharashtra|Chhatrapati Sambhajinagar|Chhatrapati Sambhajinagar': ['Chhatrapati Sambhajinagar', 'Aurangabad'],
  'Maharashtra|Nagpur|Nagpur': ['Nagpur', 'Nagpur Rural'],
  'Maharashtra|Nagpur|Kamptee': ['Kamptee', 'Nagpur'],
  'Maharashtra|Thane|Thane': ['Thane', 'Kalwa', 'Mumbra'],
  'Maharashtra|Raigad|Panvel': ['Panvel', 'Navi Mumbai'],
}

const STATE_LOOKUP = new Map(
  INDIA_STATES_AND_UTS.map((item) => [item.name.toLowerCase(), item])
)

const normalizeText = (value: unknown): string =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''

const normalizeCoordinate = (
  value: unknown,
  minimum: number,
  maximum: number
): number | null => {
  if (value === null || value === undefined || value === '') return null
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric) || numeric < minimum || numeric > maximum) return null
  return numeric
}

export const getIndiaState = (state: string): IndiaStateOrUnionTerritory | undefined =>
  STATE_LOOKUP.get(normalizeText(state).toLowerCase())

export const getDistrictSuggestions = (state: string): string[] =>
  getIndiaState(state)?.districts ?? []

export const getTalukaSuggestions = (state: string, district: string): string[] => {
  const stateInfo = getIndiaState(state)
  const resolvedDistrict = normalizeText(district)
  if (!stateInfo || !resolvedDistrict) return []
  const configured = stateInfo.talukasByDistrict?.[resolvedDistrict]
  if (configured?.length) return configured
  const caseInsensitiveMatch = Object.entries(stateInfo.talukasByDistrict ?? {}).find(
    ([key]) => key.toLowerCase() === resolvedDistrict.toLowerCase()
  )
  if (caseInsensitiveMatch) return caseInsensitiveMatch[1]
  return [resolvedDistrict]
}

export const getCitySuggestions = (
  state: string,
  district: string,
  taluka: string
): string[] => {
  const direct = CITY_SUGGESTIONS[`${state}|${district}|${taluka}`]
  if (direct?.length) return direct
  return Array.from(new Set([normalizeText(taluka), normalizeText(district)].filter(Boolean)))
}

export const normalizeSelectedLocation = (
  value: Partial<SelectedLocation> | null | undefined
): SelectedLocation => {
  const source = value && typeof value === 'object' ? value : DEFAULT_SELECTED_LOCATION
  const stateCandidate = normalizeText(source.state)
  const matchedState = getIndiaState(stateCandidate)
  const state = matchedState?.name ?? stateCandidate
  const lat = normalizeCoordinate(source.lat, -90, 90)
  const lon = normalizeCoordinate(source.lon, -180, 180)
  const coordinates =
    lat !== null && lon !== null
      ? { lat, lon }
      : {}
  return {
    state,
    district: normalizeText(source.district),
    taluka: normalizeText(source.taluka),
    city: normalizeText(source.city),
    ...coordinates,
  }
}

export const loadSelectedLocation = (): SelectedLocation => {
  if (typeof window === 'undefined') return { ...DEFAULT_SELECTED_LOCATION }
  try {
    const raw = localStorage.getItem(SELECTED_LOCATION_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_SELECTED_LOCATION }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_SELECTED_LOCATION }
    return normalizeSelectedLocation(parsed as Partial<SelectedLocation>)
  } catch {
    return { ...DEFAULT_SELECTED_LOCATION }
  }
}

export const saveSelectedLocation = (location: SelectedLocation): SelectedLocation => {
  const normalized = normalizeSelectedLocation(location)
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(SELECTED_LOCATION_STORAGE_KEY, JSON.stringify(normalized))
    } catch {
    }
    window.dispatchEvent(
      new CustomEvent<SelectedLocation>(LOCATION_CHANGE_EVENT, { detail: normalized })
    )
  }
  return normalized
}

export const formatSelectedLocation = (location: SelectedLocation): string => {
  const parts: string[] = []
  const seen = new Set<string>()
  for (const part of [location.city, location.taluka, location.district, location.state]) {
    const cleaned = normalizeText(part)
    const key = cleaned.toLowerCase()
    if (cleaned && !seen.has(key)) {
      seen.add(key)
      parts.push(cleaned)
    }
  }
  return parts.join(', ')
}

export const buildIndiaDirectoryParams = (
  location: SelectedLocation,
  system: string,
  query: string,
  locationQuery = ''
): URLSearchParams => {
  const params = new URLSearchParams()
  const freeformLocation = normalizeText(locationQuery)
  if (freeformLocation) {
    params.set('location', freeformLocation)
  } else {
    const state = normalizeText(location.state)
    const district = normalizeText(location.district)
    const taluka = normalizeText(location.taluka)
    const city = normalizeText(location.city)
    if (state) params.set('state', state)
    if (district) params.set('district', district)
    if (taluka) params.set('taluka', taluka)
    if (city) params.set('city', city)
    const lat = normalizeCoordinate(location.lat, -90, 90)
    const lon = normalizeCoordinate(location.lon, -180, 180)
    if (lat !== null && lon !== null) {
      params.set('lat', String(lat))
      params.set('lon', String(lon))
    }
  }
  const normalizedSystem = normalizeText(system).toUpperCase()
  params.set(
    'system',
    !normalizedSystem || normalizedSystem === 'ALL'
      ? 'ALL'
      : normalizedSystem === 'DENTISTRY'
        ? 'DENTAL'
        : normalizedSystem
  )
  const searchQuery = normalizeText(query)
  if (searchQuery) params.set('q', searchQuery)
  return params
}
