// =============================================================================
// WORK MANAGEMENT — Public Landing Page Content, Static Holidays & Controller
// No Supabase calls are made from this file.
// =============================================================================

// =============================================================================
// 1. PUBLIC UPDATES (Edit these 3–5 short public notices as needed)
// =============================================================================
const LANDING_UPDATES = [
  {
    id: 'u1',
    date: '2026-11-20',
    tag: { en: 'Feature', hi: 'नई सुविधा' },
    title: {
      en: 'Surveys & Field Report Collection',
      hi: 'सर्वे और फील्ड रिपोर्ट संग्रह'
    },
    body: {
      en: 'Create custom forms, collect village-wise reports with photos, and export Hindi-safe CSV and PDF summaries.',
      hi: 'कस्टम फ़ॉर्म बनाएँ, फ़ोटो सहित ग्राम-वार रिपोर्ट प्राप्त करें और हिंदी-सुरक्षित CSV व PDF सारांश डाउनलोड करें।'
    }
  },
  {
    id: 'u2',
    date: '2026-11-10',
    tag: { en: 'Update', hi: 'अपडेट' },
    title: {
      en: 'Mobile Number Sign-In Enabled',
      hi: 'मोबाइल नंबर से लॉगिन सुविधा'
    },
    body: {
      en: 'Team members can now sign in directly using their registered 10-digit mobile number and password.',
      hi: 'कर्मचारी अब अपने पंजीकृत 10-अंकीय मोबाइल नंबर और पासवर्ड से सीधे लॉगिन कर सकते हैं।'
    }
  },
  {
    id: 'u3',
    date: '2026-10-25',
    tag: { en: 'Schedule', hi: 'सूचना' },
    title: {
      en: '2026 Holiday Calendar Published',
      hi: '2026 अवकाश कैलेंडर उपलब्ध'
    },
    body: {
      en: 'All gazetted, restricted, and second-Saturday office holidays for 2026 are available in the public calendar below.',
      hi: 'वर्ष 2026 के सभी राजपत्रित, निर्बंधित और द्वितीय शनिवार अवकाश नीचे सार्वजनिक कैलेंडर में देख सकते हैं।'
    }
  },
  {
    id: 'u4',
    date: '2026-10-12',
    tag: { en: 'Notice', hi: 'सूचना' },
    title: {
      en: 'Repeating Meeting & Task Reminders',
      hi: 'नियमित मीटिंग और कार्य रिमाइंडर'
    },
    body: {
      en: 'Automated reminders automatically skip Sundays, second Saturdays, and gazetted holidays.',
      hi: 'स्वचालित रिमाइंडर रविवार, द्वितीय शनिवार और राजपत्रित अवकाश के दिनों को स्वतः छोड़कर भेजे जाते हैं।'
    }
  }
];

// =============================================================================
// 2. STATIC HOLIDAY LIST (2026) — No Supabase calls
//
// HOW TO ADD 2027 HOLIDAYS:
// Simply add entries at the bottom of LANDING_HOLIDAYS in this format:
//   { date: '2027-01-26', name: 'गणतन्त्र दिवस / Republic Day', type: 'gazetted' },
// Valid `type` values: 'gazetted' or 'restricted'.
// Sundays and 2nd Saturdays are calculated automatically for every year.
// =============================================================================
const LANDING_HOLIDAYS = [
  // Gazetted Holidays (2026)
  { date: '2026-01-03', name: 'मो. हजरत अली का जन्म दिवस', type: 'gazetted' },
  { date: '2026-01-26', name: 'गणतन्त्र दिवस', type: 'gazetted' },
  { date: '2026-02-15', name: 'महाशिवरात्रि', type: 'gazetted' },
  { date: '2026-03-02', name: 'होलिका दहन', type: 'gazetted' },
  { date: '2026-03-04', name: 'होली', type: 'gazetted' },
  { date: '2026-03-21', name: 'ईद-उल-फितर', type: 'gazetted' },
  { date: '2026-03-26', name: 'रामनवमी', type: 'gazetted' },
  { date: '2026-03-31', name: 'महावीर जयन्ती', type: 'gazetted' },
  { date: '2026-04-03', name: 'गुड फ्राइडे', type: 'gazetted' },
  { date: '2026-04-14', name: 'डॉ. भीमराव अम्बेडकर जी का जन्म दिवस', type: 'gazetted' },
  { date: '2026-05-01', name: 'बुद्ध पूर्णिमा', type: 'gazetted' },
  { date: '2026-05-27', name: 'ईद-उल-जुहा (बकरीद)', type: 'gazetted' },
  { date: '2026-06-26', name: 'मोहर्रम', type: 'gazetted' },
  { date: '2026-08-15', name: 'स्वतंत्रता दिवस', type: 'gazetted' },
  { date: '2026-08-26', name: 'ईद-ए-मिलाद/बारावफात', type: 'gazetted' },
  { date: '2026-08-28', name: 'रक्षा बन्धन', type: 'gazetted' },
  { date: '2026-09-04', name: 'जन्माष्टमी', type: 'gazetted' },
  { date: '2026-10-02', name: 'महात्मा गाँधी जयन्ती', type: 'gazetted' },
  { date: '2026-10-20', name: 'दशहरा महानवमी/विजयदशमी', type: 'gazetted' },
  { date: '2026-11-08', name: 'दीपावली', type: 'gazetted' },
  { date: '2026-11-09', name: 'गोवर्धन पूजा', type: 'gazetted' },
  { date: '2026-11-11', name: 'भैया दूज/चित्रगुप्त जयन्ती', type: 'gazetted' },
  { date: '2026-11-24', name: 'गुरूनानक जयन्ती/कार्तिक पूर्णिमा', type: 'gazetted' },
  { date: '2026-12-25', name: 'क्रिसमस डे', type: 'gazetted' },

  // Restricted Holidays (2026)
  { date: '2026-01-01', name: 'नववर्ष दिवस', type: 'restricted' },
  { date: '2026-01-14', name: 'मकर संक्रान्ति', type: 'restricted' },
  { date: '2026-01-23', name: 'वसन्त पंचमी', type: 'restricted' },
  { date: '2026-01-24', name: 'जननायक कर्पूरी ठाकुर का जन्म दिवस', type: 'restricted' },
  { date: '2026-02-01', name: 'सन्त रविदास जयन्ती', type: 'restricted' },
  { date: '2026-02-04', name: 'शवे बरात', type: 'restricted' },
  { date: '2026-03-05', name: 'होली (द्वितीय दिवस)', type: 'restricted' },
  { date: '2026-03-13', name: 'जमात-उल-विदा (अलविदा)', type: 'restricted' },
  { date: '2026-03-19', name: 'चेटीचंद जयन्ती', type: 'restricted' },
  { date: '2026-03-22', name: 'ईद-उल-फितर (द्वितीय दिवस)', type: 'restricted' },
  { date: '2026-04-04', name: 'ईस्टर सैटरडे', type: 'restricted' },
  { date: '2026-04-05', name: 'महर्षि कश्यप एवं महाराजा निषाद राज गुह्य जयन्ती', type: 'restricted' },
  { date: '2026-04-06', name: 'ईस्टर मन्डे', type: 'restricted' },
  { date: '2026-04-17', name: 'चन्द्रशेखर जयन्ती', type: 'restricted' },
  { date: '2026-04-19', name: 'परशुराम जयन्ती', type: 'restricted' },
  { date: '2026-05-09', name: 'लोकनायक महाराणा प्रताप जयन्ती', type: 'restricted' },
  { date: '2026-05-28', name: 'ईद-उल-जुहा (बकरीद, द्वितीय दिवस)', type: 'restricted' },
  { date: '2026-06-25', name: 'मोहर्रम (प्रथम दिवस)', type: 'restricted' },
  { date: '2026-08-04', name: 'चेहल्लुम', type: 'restricted' },
  { date: '2026-09-17', name: 'विश्वकर्मा पूजा', type: 'restricted' },
  { date: '2026-09-25', name: 'अनन्त चतुर्दशी', type: 'restricted' },
  { date: '2026-10-11', name: 'महाराजा अग्रसेन जयन्ती', type: 'restricted' },
  { date: '2026-10-19', name: 'दशहरा (महाष्टमी)', type: 'restricted' },
  { date: '2026-10-26', name: 'महर्षि वाल्मीकि जयन्ती', type: 'restricted' },
  { date: '2026-10-31', name: 'सरदार वल्लभ भाई पटेल एवं आचार्य नरेन्द्र देव जयन्ती', type: 'restricted' },
  { date: '2026-11-08', name: 'नरक चतुर्दशी', type: 'restricted' },
  { date: '2026-11-15', name: 'छठ पूजा पर्व', type: 'restricted' },
  { date: '2026-11-16', name: 'वीरांगना उदा देवी शहीद दिवस', type: 'restricted' },
  { date: '2026-12-16', name: 'हजरत ख्वाजा मुइनुद्दीन चिश्ती की उर्स/अजमेरी गरीब नवाज जयन्ती', type: 'restricted' },
  { date: '2026-12-23', name: 'चौधरी चरण सिंह का जन्म दिवस', type: 'restricted' },
  { date: '2026-12-24', name: 'क्रिसमस ईव', type: 'restricted' }
];

// =============================================================================
// 3. CONTACT DETAILS (Leave any field as "" to hide that line on the page)
// =============================================================================
const LANDING_CONTACT = {
  officeName: '[OFFICE NAME]',
  address: '[ADDRESS]',
  helpline: '[HELPLINE]',
  email: '[EMAIL]'
};

// =============================================================================
// 4. ALL LANDING PAGE TEXT (English + Hindi)
// Keep "Work Management" in English in both languages.
// =============================================================================
const LANDING_CONTENT = {
  en: {
    skipToContent: 'Skip to main content',
    nav: {
      home: 'Home',
      features: 'Features',
      calendar: 'Calendar',
      about: 'About',
      help: 'Help',
      contact: 'Contact'
    },
    controls: {
      login: 'Login',
      langToggle: 'हिंदी',
      langAria: 'Switch language to Hindi',
      contrastAria: 'Toggle high contrast mode',
      contrastLabel: 'Contrast',
      menuAria: 'Open navigation menu'
    },
    hero: {
      eyebrow: 'Work Management Portal',
      titleStart: 'Organise daily tasks with ',
      titleAccent: 'clarity',
      titleEnd: ' and accountability',
      tagline: 'One workspace for assignments, field reports, announcements, and holiday schedules.',
      description: 'Assign tasks with clear deadlines, collect village-wise survey reports with photos, and keep every team member informed across web and mobile.',
      ctaPrimary: 'Login',
      ctaSecondary: 'Learn more'
    },
    preview: {
      windowTitle: 'Work Management — Sample Workspace',
      badge: 'Sample Preview',
      colTasks: 'Active Assignments (Sample)',
      task1Title: 'Field Inspection Checklist',
      task1Meta: 'Assigned to Rajesh Verma · Due Friday',
      task1Status: 'In Progress',
      task2Title: 'Monthly Block Summary',
      task2Meta: 'Assigned to Sunita Devi · Due Monday',
      task2Status: 'Accepted',
      task3Title: 'Water Point Photo Survey',
      task3Meta: 'Assigned to Amit Kumar · Completed',
      task3Status: 'Done',
      noticeLabel: 'Announcement',
      noticeText: 'Weekly review meeting scheduled for Monday at 10:30 AM.'
    },
    features: {
      heading: 'Built for everyday coordination',
      subheading: 'Everything your office needs in one clean workspace.',
      items: [
        { icon: '📋', title: 'Task Management', desc: 'Assign, track, and complete daily work orders with clear deadlines.' },
        { icon: '👥', title: 'Team Collaboration', desc: 'Share updates, comments, and files across your entire team.' },
        { icon: '📊', title: 'Surveys and Reports', desc: 'Collect structured field data with photos and export CSV or PDF.' },
        { icon: '🔔', title: 'Smart Notifications', desc: 'Timely reminders for tasks, meetings, and pending reports.' },
        { icon: '🔒', title: 'Secure and Reliable', desc: 'Role-based access for authorised staff on web and mobile.' }
      ]
    },
    calendar: {
      heading: 'Office Holiday Calendar',
      subheading: 'Read-only monthly schedule with gazetted, restricted, and weekly off days.',
      prevMonth: 'Prev',
      nextMonth: 'Next',
      weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      legendGazetted: 'Gazetted',
      legendRestricted: 'Restricted',
      legendWeekly: 'Sunday / 2nd Sat',
      upcomingTitle: 'Upcoming Holidays',
      noUpcoming: 'No upcoming holidays listed for this period.',
      noMonthHolidays: 'No gazetted or restricted holidays in this month.',
      typeLabels: { gazetted: 'Gazetted', restricted: 'Restricted', weekly: 'Weekly Off' },
      sundayName: 'Weekly Off (Sunday)',
      secondSatName: 'Second Saturday'
    },
    about: {
      heading: 'Work Smarter, Achieve More',
      subheading: 'Designed for supervisors and field staff to stay aligned without paperwork delays.',
      checklist: [
        'Track every assignment from creation to completion with full status history.',
        'Collect standardised field reports and compressed photos directly from mobile.',
        'Switch between English and Hindi interfaces with readable Devanagari text.',
        'Export Hindi-safe CSV spreadsheets and printable PDF summaries in one click.'
      ],
      mockupCaption: 'Works smoothly on desktop browsers and mobile devices'
    },
    updates: {
      heading: 'Latest Updates',
      subheading: 'Public announcements and recent portal improvements.'
    },
    cta: {
      heading: 'Ready to get started?',
      desc: 'Sign in with your registered email or 10-digit mobile number to open your Work Management dashboard.',
      button: 'Login to Work Management'
    },
    contact: {
      heading: 'Help & Contact',
      subheading: 'Reach out to your office coordinator for account access or assistance.',
      labels: {
        officeName: 'Office',
        address: 'Address',
        helpline: 'Helpline',
        email: 'Email'
      },
      helpNote: 'Forgot your password or need a new account? Contact your office administrator listed above.'
    },
    footer: {
      note: 'Authorised users only.',
      version: 'Work Management · v1.0.0'
    }
  },
  hi: {
    skipToContent: 'मुख्य सामग्री पर जाएँ',
    nav: {
      home: 'होम',
      features: 'सुविधाएँ',
      calendar: 'कैलेंडर',
      about: 'परिचय',
      help: 'सहायता',
      contact: 'संपर्क'
    },
    controls: {
      login: 'लॉगिन',
      langToggle: 'English',
      langAria: 'Switch language to English',
      contrastAria: 'हाई कॉन्ट्रास्ट मोड बदलें',
      contrastLabel: 'कॉन्ट्रास्ट',
      menuAria: 'नेविगेशन मेनू खोलें'
    },
    hero: {
      eyebrow: 'Work Management पोर्टल',
      titleStart: 'दैनिक कार्यों का प्रबंधन, अब अधिक ',
      titleAccent: 'स्पष्ट',
      titleEnd: ' और व्यवस्थित',
      tagline: 'कार्य आवंटन, फील्ड रिपोर्ट, सूचनाओं और अवकाश कैलेंडर के लिए एक साझा मंच।',
      description: 'स्पष्ट समय-सीमा के साथ कार्य सौंपें, फ़ोटो सहित ग्राम-वार सर्वे रिपोर्ट एकत्र करें और वेब व मोबाइल पर पूरी टीम को सूचित रखें।',
      ctaPrimary: 'लॉगिन करें',
      ctaSecondary: 'अधिक जानें'
    },
    preview: {
      windowTitle: 'Work Management — नमूना डैशबोर्ड',
      badge: 'नमूना झलक',
      colTasks: 'सक्रिय कार्य (नमूना)',
      task1Title: 'क्षेत्रीय निरीक्षण सूची',
      task1Meta: 'राजेश वर्मा · अंतिम तिथि: शुक्रवार',
      task1Status: 'प्रगति पर',
      task2Title: 'मासिक ब्लॉक सारांश',
      task2Meta: 'सुनीता देवी · अंतिम तिथि: सोमवार',
      task2Status: 'स्वीकृत',
      task3Title: 'जल स्रोत फ़ोटो सर्वे',
      task3Meta: 'अमित कुमार · पूर्ण',
      task3Status: 'पूर्ण',
      noticeLabel: 'सूचना',
      noticeText: 'साप्ताहिक समीक्षा बैठक सोमवार प्रातः 10:30 बजे निर्धारित है।'
    },
    features: {
      heading: 'दैनिक समन्वय के लिए निर्मित',
      subheading: 'आपके कार्यालय की आवश्यक सुविधाएँ एक सरल और स्वच्छ मंच पर।',
      items: [
        { icon: '📋', title: 'कार्य प्रबंधन', desc: 'स्पष्ट समय-सीमा के साथ दैनिक कार्य सौंपें, ट्रैक करें और पूरा करें।' },
        { icon: '👥', title: 'टीम सहयोग', desc: 'पूरी टीम के साथ अपडेट, टिप्पणियाँ और फ़ाइलें साझा करें।' },
        { icon: '📊', title: 'सर्वे और रिपोर्ट', desc: 'फ़ोटो सहित क्षेत्रीय डेटा एकत्र करें और CSV या PDF निर्यात करें।' },
        { icon: '🔔', title: 'स्मार्ट सूचनाएँ', desc: 'कार्यों, बैठकों और लंबित रिपोर्ट के लिए समय पर रिमाइंडर।' },
        { icon: '🔒', title: 'सुरक्षित और विश्वसनीय', desc: 'अधिकृत कर्मचारियों के लिए वेब और मोबाइल पर सुरक्षित पहुँच।' }
      ]
    },
    calendar: {
      heading: 'कार्यालय अवकाश कैलेंडर',
      subheading: 'राजपत्रित, निर्बंधित और साप्ताहिक अवकाशों का मासिक विवरण।',
      prevMonth: 'पिछला',
      nextMonth: 'अगला',
      weekdays: ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'],
      legendGazetted: 'राजपत्रित',
      legendRestricted: 'निर्बंधित',
      legendWeekly: 'रविवार / द्वितीय शनि',
      upcomingTitle: 'आगामी अवकाश',
      noUpcoming: 'इस अवधि के लिए कोई आगामी अवकाश सूचीबद्ध नहीं है।',
      noMonthHolidays: 'इस माह में कोई राजपत्रित या निर्बंधित अवकाश नहीं है।',
      typeLabels: { gazetted: 'राजपत्रित', restricted: 'निर्बंधित', weekly: 'साप्ताहिक अवकाश' },
      sundayName: 'साप्ताहिक अवकाश (रविवार)',
      secondSatName: 'द्वितीय शनिवार'
    },
    about: {
      heading: 'स्मार्ट कार्य, बेहतर परिणाम',
      subheading: 'अधिकारियों और क्षेत्रीय कर्मचारियों के बीच बिना देरी तालमेल के लिए बनाया गया।',
      checklist: [
        'कार्य बनने से लेकर पूर्ण होने तक प्रत्येक चरण का पूरा विवरण देखें।',
        'मोबाइल से सीधे मानकीकृत फील्ड रिपोर्ट और संपीड़ित फ़ोटो भेजें।',
        'पठनीय देवनागरी फ़ॉन्ट के साथ हिंदी और अंग्रेज़ी के बीच आसानी से बदलें।',
        'एक क्लिक में हिंदी-सुरक्षित CSV और प्रिंट करने योग्य PDF सारांश डाउनलोड करें।'
      ],
      mockupCaption: 'डेस्कटॉप ब्राउज़र और मोबाइल फ़ोन दोनों पर सहज संचालन'
    },
    updates: {
      heading: 'नवीनतम अपडेट',
      subheading: 'सार्वजनिक सूचनाएँ और पोर्टल के हालिया सुधार।'
    },
    cta: {
      heading: 'शुरू करने के लिए तैयार हैं?',
      desc: 'अपने Work Management डैशबोर्ड को खोलने के लिए पंजीकृत ईमेल या 10-अंकीय मोबाइल नंबर से लॉगिन करें।',
      button: 'Work Management में लॉगिन करें'
    },
    contact: {
      heading: 'सहायता एवं संपर्क',
      subheading: 'खाते की पहुँच या तकनीकी सहायता के लिए अपने कार्यालय समन्वयक से संपर्क करें।',
      labels: {
        officeName: 'कार्यालय',
        address: 'पता',
        helpline: 'हेल्पलाइन',
        email: 'ईमेल'
      },
      helpNote: 'पासवर्ड भूल गए हैं या नया खाता चाहिए? ऊपर दिए गए कार्यालय प्रशासक से संपर्क करें।'
    },
    footer: {
      note: 'केवल अधिकृत उपयोगकर्ताओं के लिए।',
      version: 'Work Management · v1.0.0'
    }
  }
};

// =============================================================================
// 5. STATE, PREFERENCES & HOLIDAY HELPERS
// =============================================================================
const landingState = {
  lang: 'en',
  textSize: 'md', // 'sm' | 'md' | 'lg'
  highContrast: false,
  calYear: new Date().getFullYear(),
  calMonth: new Date().getMonth() // 0-11
};

function readLandingPref(key, fallback) {
  try {
    const val = localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch (e) {
    return fallback;
  }
}

function writeLandingPref(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch (e) {}
}

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function makeLandingDateStr(year, month0, day) {
  return `${year}-${pad2(month0 + 1)}-${pad2(day)}`;
}

function getLandingMonthHolidaysMap(year, month0, lang) {
  const c = LANDING_CONTENT[lang] || LANDING_CONTENT.en;
  const prefix = `${year}-${pad2(month0 + 1)}-`;
  const map = new Map();

  // 1. Add static holidays from LANDING_HOLIDAYS
  LANDING_HOLIDAYS.forEach(h => {
    if (h.date && h.date.startsWith(prefix)) {
      if (!map.has(h.date)) map.set(h.date, []);
      map.get(h.date).push({ date: h.date, name: h.name, type: h.type || 'gazetted' });
    }
  });

  // 2. Compute Sundays & 2nd Saturdays for this month
  const daysInMonth = new Date(year, month0 + 1, 0).getDate();
  let satCount = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, month0, d);
    const dow = dt.getDay();
    const dateStr = makeLandingDateStr(year, month0, d);
    if (dow === 0) {
      if (!map.has(dateStr)) map.set(dateStr, []);
      map.get(dateStr).push({ date: dateStr, name: c.calendar.sundayName, type: 'weekly' });
    } else if (dow === 6) {
      satCount++;
      if (satCount === 2) {
        if (!map.has(dateStr)) map.set(dateStr, []);
        map.get(dateStr).push({ date: dateStr, name: c.calendar.secondSatName, type: 'weekly' });
      }
    }
  }

  return map;
}

function getLandingUpcomingHolidays(fromDateStr, limit = 8) {
  const list = LANDING_HOLIDAYS
    .filter(h => h.date >= fromDateStr)
    .sort((a, b) => a.date.localeCompare(b.date));
  return list.slice(0, limit);
}

function formatLandingDateLabel(dateStr, lang) {
  const parts = String(dateStr || '').split('-').map(Number);
  if (parts.length !== 3) return dateStr;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

function lpEsc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// =============================================================================
// 6. VIEW ROUTING HELPERS
// =============================================================================
function showLandingView() {
  const lv = $('landing-view');
  if (!lv) return;
  lv.classList.remove('hidden');
  $('auth-view')?.classList.add('hidden');
  $('app-view')?.classList.add('hidden');
  document.body.classList.remove('app-theme');
  applyLandingPreferences();
}

function openLoginFromLanding() {
  if (typeof showAuth === 'function') {
    showAuth();
  } else {
    $('landing-view')?.classList.add('hidden');
    $('auth-view')?.classList.remove('hidden');
  }
  const h = window.location.hash || '';
  if (!h.startsWith('#survey=') && !h.startsWith('#task=') && !h.startsWith('#notice=')) {
    try {
      window.location.hash = '#login';
    } catch (e) {}
  }
  $('login-email')?.focus();
}

function backToHomeFromLogin() {
  if (typeof isNativeApp === 'function' && isNativeApp()) return;
  try {
    if (window.location.hash === '#login') {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  } catch (e) {}
  showLandingView();
}

// =============================================================================
// 7. RENDERING
// =============================================================================
function applyLandingPreferences() {
  const lv = $('landing-view');
  if (!lv) return;
  lv.setAttribute('data-landing-size', landingState.textSize);
  lv.setAttribute('data-landing-contrast', landingState.highContrast ? 'high' : 'normal');
  document.documentElement.lang = landingState.lang === 'hi' ? 'hi' : 'en';

  ['sm', 'md', 'lg'].forEach(sz => {
    const btn = $(`lp-size-${sz}`);
    if (btn) btn.classList.toggle('is-active', landingState.textSize === sz);
    document.querySelectorAll(`[data-lp-size="${sz}"]`).forEach(el => {
      el.classList.toggle('is-active', landingState.textSize === sz);
    });
  });
  const cBtn = $('lp-contrast-btn');
  if (cBtn) {
    cBtn.classList.toggle('is-active', landingState.highContrast);
    cBtn.setAttribute('aria-pressed', landingState.highContrast ? 'true' : 'false');
  }
  document.querySelectorAll('[data-lp-contrast]').forEach(el => {
    el.classList.toggle('is-active', landingState.highContrast);
    el.setAttribute('aria-pressed', landingState.highContrast ? 'true' : 'false');
  });
}

function renderLandingTexts() {
  const lang = landingState.lang === 'hi' ? 'hi' : 'en';
  const c = LANDING_CONTENT[lang];

  const setTxt = (id, txt) => {
    const el = $(id);
    if (el) el.textContent = txt;
  };

  setTxt('lp-skip-link', c.skipToContent);
  setTxt('lp-nav-home', c.nav.home);
  setTxt('lp-nav-features', c.nav.features);
  setTxt('lp-nav-calendar', c.nav.calendar);
  setTxt('lp-nav-about', c.nav.about);
  setTxt('lp-nav-help', c.nav.help);
  setTxt('lp-nav-contact', c.nav.contact);

  setTxt('lp-header-login', c.controls.login);
  setTxt('lp-lang-btn', c.controls.langToggle);
  $('lp-lang-btn')?.setAttribute('aria-label', c.controls.langAria);
  document.querySelectorAll('[data-lp-lang]').forEach(el => {
    el.textContent = c.controls.langToggle;
    el.setAttribute('aria-label', c.controls.langAria);
  });
  setTxt('lp-contrast-label', c.controls.contrastLabel);
  $('lp-contrast-btn')?.setAttribute('aria-label', c.controls.contrastAria);
  document.querySelectorAll('[data-lp-contrast-label]').forEach(el => {
    el.textContent = c.controls.contrastLabel;
  });
  document.querySelectorAll('[data-lp-contrast]').forEach(el => {
    el.setAttribute('aria-label', c.controls.contrastAria);
  });
  $('lp-menu-btn')?.setAttribute('aria-label', c.controls.menuAria);

  // Hero
  setTxt('lp-hero-eyebrow', c.hero.eyebrow);
  setTxt('lp-hero-title-start', c.hero.titleStart);
  setTxt('lp-hero-title-accent', c.hero.titleAccent);
  setTxt('lp-hero-title-end', c.hero.titleEnd);
  setTxt('lp-hero-tagline', c.hero.tagline);
  setTxt('lp-hero-desc', c.hero.description);
  setTxt('lp-hero-login-btn', c.hero.ctaPrimary);
  setTxt('lp-hero-learn-btn', c.hero.ctaSecondary);

  // Preview card
  setTxt('lp-pv-window-title', c.preview.windowTitle);
  setTxt('lp-pv-badge', c.preview.badge);
  setTxt('lp-pv-col-tasks', c.preview.colTasks);
  setTxt('lp-pv-t1-title', c.preview.task1Title);
  setTxt('lp-pv-t1-meta', c.preview.task1Meta);
  setTxt('lp-pv-t1-status', c.preview.task1Status);
  setTxt('lp-pv-t2-title', c.preview.task2Title);
  setTxt('lp-pv-t2-meta', c.preview.task2Meta);
  setTxt('lp-pv-t2-status', c.preview.task2Status);
  setTxt('lp-pv-t3-title', c.preview.task3Title);
  setTxt('lp-pv-t3-meta', c.preview.task3Meta);
  setTxt('lp-pv-t3-status', c.preview.task3Status);
  setTxt('lp-pv-notice-label', c.preview.noticeLabel);
  setTxt('lp-pv-notice-text', c.preview.noticeText);

  // Features (5 cards)
  setTxt('lp-features-heading', c.features.heading);
  setTxt('lp-features-sub', c.features.subheading);
  const featGrid = $('lp-features-grid');
  if (featGrid) {
    featGrid.innerHTML = c.features.items.map(f => `
      <article class="lp-feature-card lp-reveal">
        <div class="lp-feature-icon" aria-hidden="true">${f.icon}</div>
        <h3>${lpEsc(f.title)}</h3>
        <p>${lpEsc(f.desc)}</p>
      </article>
    `).join('');
  }

  // Calendar section headers
  setTxt('lp-cal-heading', c.calendar.heading);
  setTxt('lp-cal-sub', c.calendar.subheading);
  setTxt('lp-cal-prev', `‹ ${c.calendar.prevMonth}`);
  setTxt('lp-cal-next', `${c.calendar.nextMonth} ›`);
  setTxt('lp-leg-gaz', c.calendar.legendGazetted);
  setTxt('lp-leg-res', c.calendar.legendRestricted);
  setTxt('lp-leg-wk', c.calendar.legendWeekly);
  setTxt('lp-upcoming-title', c.calendar.upcomingTitle);

  // About / Work Smarter section
  setTxt('lp-about-heading', c.about.heading);
  setTxt('lp-about-sub', c.about.subheading);
  setTxt('lp-mockup-caption', c.about.mockupCaption);
  const chkList = $('lp-about-checklist');
  if (chkList) {
    chkList.innerHTML = c.about.checklist.map(item => `
      <li><span class="lp-check-mark" aria-hidden="true">✓</span><span>${lpEsc(item)}</span></li>
    `).join('');
  }

  // Latest Updates
  setTxt('lp-updates-heading', c.updates.heading);
  setTxt('lp-updates-sub', c.updates.subheading);
  const updGrid = $('lp-updates-grid');
  if (updGrid) {
    updGrid.innerHTML = LANDING_UPDATES.map(u => `
      <article class="lp-update-card lp-reveal">
        <div class="lp-update-top">
          <span class="lp-update-tag">${lpEsc(u.tag[lang] || u.tag.en)}</span>
          <time datetime="${lpEsc(u.date)}">${lpEsc(formatLandingDateLabel(u.date, lang))}</time>
        </div>
        <h3>${lpEsc(u.title[lang] || u.title.en)}</h3>
        <p>${lpEsc(u.body[lang] || u.body.en)}</p>
      </article>
    `).join('');
  }

  // Closing CTA
  setTxt('lp-cta-heading', c.cta.heading);
  setTxt('lp-cta-desc', c.cta.desc);
  setTxt('lp-cta-btn', c.cta.button);

  // Contact
  setTxt('lp-contact-heading', c.contact.heading);
  setTxt('lp-contact-sub', c.contact.subheading);
  setTxt('lp-help-note', c.contact.helpNote);
  renderLandingContact(c);

  // Footer
  setTxt('lp-footer-note', c.footer.note);
  setTxt('lp-footer-version', c.footer.version);

  renderLandingCalendar();
  observeLandingReveals();
}

function renderLandingContact(c) {
  const list = $('lp-contact-list');
  if (!list) return;
  const entries = [
    { key: 'officeName', icon: '🏛️', value: LANDING_CONTACT.officeName },
    { key: 'address', icon: '📍', value: LANDING_CONTACT.address },
    { key: 'helpline', icon: '📞', value: LANDING_CONTACT.helpline },
    { key: 'email', icon: '✉️', value: LANDING_CONTACT.email }
  ].filter(item => String(item.value || '').trim() !== '');

  if (entries.length === 0) {
    list.innerHTML = '';
    list.classList.add('hidden');
    return;
  }
  list.classList.remove('hidden');
  list.innerHTML = entries.map(item => `
    <div class="lp-contact-item">
      <span class="lp-contact-icon" aria-hidden="true">${item.icon}</span>
      <div>
        <div class="lp-contact-label">${lpEsc(c.contact.labels[item.key])}</div>
        <div class="lp-contact-val">${lpEsc(item.value)}</div>
      </div>
    </div>
  `).join('');
}

function renderLandingCalendar() {
  const lang = landingState.lang === 'hi' ? 'hi' : 'en';
  const c = LANDING_CONTENT[lang];
  const year = landingState.calYear;
  const month0 = landingState.calMonth;

  const titleEl = $('lp-cal-month-label');
  if (titleEl) {
    const dt = new Date(year, month0, 1);
    titleEl.textContent = dt.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
      month: 'long',
      year: 'numeric'
    });
  }

  const wkEl = $('lp-cal-weekdays');
  if (wkEl) {
    wkEl.innerHTML = c.calendar.weekdays.map(w => `<div class="lp-cal-wk">${lpEsc(w)}</div>`).join('');
  }

  const gridEl = $('lp-cal-days');
  if (gridEl) {
    const firstDow = new Date(year, month0, 1).getDay();
    const daysInMonth = new Date(year, month0 + 1, 0).getDate();
    const holMap = getLandingMonthHolidaysMap(year, month0, lang);

    const today = new Date();
    const todayStr = makeLandingDateStr(today.getFullYear(), today.getMonth(), today.getDate());

    const cells = [];
    for (let i = 0; i < firstDow; i++) {
      cells.push('<div class="lp-cal-day is-empty" aria-hidden="true"></div>');
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = makeLandingDateStr(year, month0, d);
      const dayHols = holMap.get(dateStr) || [];
      const hasGaz = dayHols.some(h => h.type === 'gazetted');
      const hasRes = dayHols.some(h => h.type === 'restricted');
      const hasWk = dayHols.some(h => h.type === 'weekly');
      const isToday = dateStr === todayStr;

      let typeCls = '';
      if (hasGaz) typeCls = 'has-gaz';
      else if (hasRes) typeCls = 'has-res';
      else if (hasWk) typeCls = 'has-wk';

      const tooltip = dayHols.map(h => h.name).join(' · ');
      cells.push(`
        <div class="lp-cal-day ${typeCls} ${isToday ? 'is-today' : ''}" ${tooltip ? `title="${lpEsc(tooltip)}" aria-label="${lpEsc(dateStr + ': ' + tooltip)}"` : ''}>
          <span class="lp-cal-num">${d}</span>
          ${dayHols.length > 0 ? '<span class="lp-cal-dot" aria-hidden="true"></span>' : ''}
        </div>
      `);
    }
    gridEl.innerHTML = cells.join('');
  }

  // Upcoming holidays list (starting from today, or from the viewed month if viewing another year/month)
  const upEl = $('lp-upcoming-list');
  if (upEl) {
    const today = new Date();
    const todayStr = makeLandingDateStr(today.getFullYear(), today.getMonth(), today.getDate());
    const upcoming = getLandingUpcomingHolidays(todayStr, 7);
    if (upcoming.length === 0) {
      upEl.innerHTML = `<p class="lp-muted">${lpEsc(c.calendar.noUpcoming)}</p>`;
    } else {
      upEl.innerHTML = upcoming.map(h => `
        <div class="lp-upcoming-row">
          <div class="lp-upcoming-date">${lpEsc(formatLandingDateLabel(h.date, lang))}</div>
          <div class="lp-upcoming-info">
            <div class="lp-upcoming-name">${lpEsc(h.name)}</div>
            <span class="lp-hol-pill is-${lpEsc(h.type)}">${lpEsc(c.calendar.typeLabels[h.type] || h.type)}</span>
          </div>
        </div>
      `).join('');
    }
  }
}

let landingRevealObserver = null;
function observeLandingReveals() {
  const els = document.querySelectorAll('#landing-view .lp-reveal');
  const reduced = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || typeof IntersectionObserver === 'undefined') {
    els.forEach(el => el.classList.add('is-visible'));
    return;
  }
  if (!landingRevealObserver) {
    landingRevealObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          landingRevealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08 });
  }
  els.forEach(el => {
    if (!el.classList.contains('is-visible')) landingRevealObserver.observe(el);
  });
}

// =============================================================================
// 8. INIT & EVENT LISTENERS
// =============================================================================
function initLandingPage() {
  if (!$('landing-view')) return;

  landingState.lang = readLandingPref('wm-landing-lang', 'en') === 'hi' ? 'hi' : 'en';
  const savedSize = readLandingPref('wm-landing-size', 'md');
  landingState.textSize = ['sm', 'md', 'lg'].includes(savedSize) ? savedSize : 'md';
  landingState.highContrast = readLandingPref('wm-landing-contrast', '0') === '1';

  applyLandingPreferences();
  renderLandingTexts();

  const toggleLandingLang = () => {
    landingState.lang = landingState.lang === 'en' ? 'hi' : 'en';
    writeLandingPref('wm-landing-lang', landingState.lang);
    applyLandingPreferences();
    renderLandingTexts();
  };
  const setLandingSize = (sz) => {
    landingState.textSize = sz;
    writeLandingPref('wm-landing-size', sz);
    applyLandingPreferences();
  };
  const toggleLandingContrast = () => {
    landingState.highContrast = !landingState.highContrast;
    writeLandingPref('wm-landing-contrast', landingState.highContrast ? '1' : '0');
    applyLandingPreferences();
  };

  // Language switch (desktop + mobile menu)
  $('lp-lang-btn')?.addEventListener('click', toggleLandingLang);
  document.querySelectorAll('[data-lp-lang]').forEach(el => {
    el.addEventListener('click', toggleLandingLang);
  });

  // Text size controls (A-, A, A+)
  ['sm', 'md', 'lg'].forEach(sz => {
    $(`lp-size-${sz}`)?.addEventListener('click', () => setLandingSize(sz));
    document.querySelectorAll(`[data-lp-size="${sz}"]`).forEach(el => {
      el.addEventListener('click', () => setLandingSize(sz));
    });
  });

  // High contrast toggle (desktop + mobile menu)
  $('lp-contrast-btn')?.addEventListener('click', toggleLandingContrast);
  document.querySelectorAll('[data-lp-contrast]').forEach(el => {
    el.addEventListener('click', toggleLandingContrast);
  });

  // Mobile nav menu toggle + outside click + Escape close
  const menuBtn = $('lp-menu-btn');
  const navLinks = $('lp-nav-links');
  const closeLandingMenu = () => {
    navLinks?.classList.remove('is-open');
    menuBtn?.setAttribute('aria-expanded', 'false');
  };
  if (typeof window !== 'undefined') {
    window.closeLandingMenu = closeLandingMenu;
  }
  menuBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = navLinks?.classList.toggle('is-open');
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  navLinks?.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', closeLandingMenu);
  });
  document.addEventListener('click', (e) => {
    if (!navLinks?.classList.contains('is-open')) return;
    const header = $('lp-home');
    if (header && !header.contains(e.target)) {
      closeLandingMenu();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && navLinks?.classList.contains('is-open')) {
      closeLandingMenu();
    }
  });

  // Calendar Prev / Next
  $('lp-cal-prev')?.addEventListener('click', () => {
    landingState.calMonth--;
    if (landingState.calMonth < 0) {
      landingState.calMonth = 11;
      landingState.calYear--;
    }
    renderLandingCalendar();
  });
  $('lp-cal-next')?.addEventListener('click', () => {
    landingState.calMonth++;
    if (landingState.calMonth > 11) {
      landingState.calMonth = 0;
      landingState.calYear++;
    }
    renderLandingCalendar();
  });

  // Login buttons on landing page
  ['lp-header-login', 'lp-hero-login-btn', 'lp-cta-btn'].forEach(id => {
    $(id)?.addEventListener('click', openLoginFromLanding);
  });

  // Back to home link on login card
  $('auth-back-home-btn')?.addEventListener('click', backToHomeFromLogin);
  if (typeof isNativeApp === 'function' && isNativeApp()) {
    $('auth-back-home-btn')?.classList.add('hidden');
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initLandingPage);
  } else {
    initLandingPage();
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    LANDING_CONTENT,
    LANDING_HOLIDAYS,
    LANDING_UPDATES,
    getLandingMonthHolidaysMap,
    getLandingUpcomingHolidays
  };
}
