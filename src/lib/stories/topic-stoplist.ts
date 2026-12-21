// Names that join unrelated news and so never make a big topic: places,
// countries and generic words seen in the 2026-12-16..21 dry runs.
const PLACES = [
  // Vietnam
  'việt nam', 'vietnam', 'hà nội', 'hồ chí minh', 'thành phố hồ chí minh', 'tp hồ chí minh', 'tphcm', 'hcm',
  'sài gòn', 'đà nẵng', 'hải phòng', 'cần thơ', 'huế', 'thừa thiên huế', 'quảng ninh', 'hạ long', 'lâm đồng',
  'đà lạt', 'khánh hòa', 'nha trang', 'phú quốc', 'kiên giang', 'an giang', 'cà mau', 'bạc liêu', 'sóc trăng',
  'vĩnh long', 'trà vinh', 'bến tre', 'đồng tháp', 'tiền giang', 'long an', 'tây ninh', 'bình dương',
  'đồng nai', 'bà rịa', 'vũng tàu', 'bình phước', 'bình thuận', 'ninh thuận', 'phú yên', 'bình định',
  'quảng ngãi', 'quảng nam', 'hội an', 'quảng trị', 'quảng bình', 'hà tĩnh', 'nghệ an', 'thanh hóa',
  'ninh bình', 'nam định', 'thái bình', 'hà nam', 'hưng yên', 'hải dương', 'bắc ninh', 'bắc giang',
  'vĩnh phúc', 'phú thọ', 'thái nguyên', 'tuyên quang', 'hà giang', 'cao bằng', 'lạng sơn', 'lào cai',
  'sa pa', 'yên bái', 'điện biên', 'lai châu', 'sơn la', 'hòa bình', 'bắc kạn', 'gia lai', 'kon tum',
  'đắk lắk', 'đắk nông', 'hậu giang', 'nội bài', 'tân sơn nhất', 'long thành', 'miền bắc', 'miền nam',
  'miền trung', 'tây nguyên', 'đồng bằng sông cửu long',
  // World
  'trung quốc', 'hoa kỳ', 'mỹ', 'nhật bản', 'hàn quốc', 'triều tiên', 'ấn độ', 'nga', 'ukraine', 'anh',
  'pháp', 'đức', 'ý', 'tây ban nha', 'canada', 'úc', 'australia', 'thái lan', 'singapore', 'malaysia',
  'indonesia', 'philippines', 'campuchia', 'lào', 'myanmar', 'đài loan', 'hồng kông', 'trung đông',
  'israel', 'iran', 'châu á', 'châu âu', 'châu phi', 'đông nam á', 'asean', 'liên hợp quốc', 'washington',
  'bắc kinh', 'tokyo', 'seoul', 'bangkok', 'london', 'paris',
];
const GENERIC = [
  'index', 'concert', 'trung', 'awards', 'award', 'show', 'festival', 'online', 'live', 'tour', 'top',
  'news', 'trend', 'video', 'clip', 'idol', 'gen z', 'phó thủ', 'cựu thủ', 'thủ tướng', 'chủ tịch',
  'bộ trưởng', 'quốc hội', 'chính phủ', 'nhà nước',
  // English business words that follow a brand ("Vietravel Airlines", "Saigontourist Group").
  'airlines', 'airline', 'airways', 'group', 'bank', 'holdings', 'corp', 'corporation',
  'company', 'global', 'international', 'media', 'entertainment', 'studio', 'studios', 'securities',
  'capital', 'land', 'motors', 'travel', 'tourist', 'resort', 'hotel', 'coffee',
];

export const TOPIC_STOPLIST: ReadonlySet<string> = new Set([...PLACES, ...GENERIC]);
