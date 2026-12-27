export const TRANSLATIONS = {
  en: {
    search: "Search",
    offers: "Offers",
    help: "Help",
    track: "Track",
    signIn: "Sign In",
    cart: "Cart",
    mindTitle: "What's on your mind?",
    aiPicksTitle: "AI Recommended Near You",
    topChains: "Top restaurants in",
    allRestaurants: "Restaurants with online food delivery in",
    voicePlaceholder: "Search for restaurants and food...",
    deliveryPin: "Your Delivery PIN",
    pinHint: "Share this 6-digit PIN with your rider ONLY after receiving your order.",
    changeDrop: "Change Delivery Location",
    liveTrack: "Live Order Tracking",
    placeOrder: "Place Order",
    cod: "Cash on Delivery",
    onlinePay: "Online Payment (UPI / Card)",
  },
  hi: {
    search: "खोजें",
    offers: "ऑफ़र",
    help: "मदद",
    track: "ट्रैक",
    signIn: "लॉग इन",
    cart: "कार्ट",
    mindTitle: "आज क्या खाना पसंद करेंगे?",
    aiPicksTitle: "आपके पास AI की पसंद",
    topChains: "शीर्ष रेस्टोरेंट -",
    allRestaurants: "ऑनलाइन डिलीवरी वाले रेस्टोरेंट -",
    voicePlaceholder: "रेस्टोरेंट या खाना खोजें...",
    deliveryPin: "आपका डिलीवरी PIN",
    pinHint: "ऑर्डर मिलने के बाद ही यह 6-अंकों का PIN राइडर को बताएं।",
    changeDrop: "डिलीवरी लोकेशन बदलें",
    liveTrack: "लाइव ऑर्डर ट्रैकिंग",
    placeOrder: "ऑर्डर करें",
    cod: "कैश ऑन डिलीवरी",
    onlinePay: "ऑनलाइन भुगतान (UPI / कार्ड)",
  },
  te: {
    search: "వెతకండి",
    offers: "ఆఫర్లు",
    help: "సహాయం",
    track: "ట్రాక్",
    signIn: "సైన్ ఇన్",
    cart: "కార్ట్",
    mindTitle: "మీకు ఏమి తినాలని ఉంది?",
    aiPicksTitle: "మీ దగ్గర AI సిఫార్సులు",
    topChains: "ఉత్తమ రెస్టారెంట్లు -",
    allRestaurants: "ఆన్‌లైన్ డెలివరీ రెస్టారెంట్లు -",
    voicePlaceholder: "రెస్టారెంట్లు లేదా ఫుడ్ వెతకండి...",
    deliveryPin: "మీ డెలివరీ PIN",
    pinHint: "ఆర్డర్ అందుకున్న తర్వాతే ఈ 6 అంకెల PIN ను రైడర్‌కు చెప్పండి.",
    changeDrop: "డెలివరీ లొకేషన్ మార్చండి",
    liveTrack: "లైవ్ ఆర్డర్ ట్రాకింగ్",
    placeOrder: "ఆర్డర్ చేయండి",
    cod: "క్యాష్ ఆన్ డెలివరీ",
    onlinePay: "ఆన్‌లైన్ చెల్లింపు (UPI / కార్డ్)",
  },
};

export function speakText(text, lang = "en") {
  if (!("speechSynthesis" in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = { en: "en-IN", hi: "hi-IN", te: "te-IN" }[lang] || "en-IN";
    u.rate = 1.0;
    window.speechSynthesis.speak(u);
  } catch {
    // ignore speech synthesis errors
  }
}
