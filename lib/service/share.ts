/** Customer message for sending a quote link (pure: used on the client to open WhatsApp/SMS). */
export function quoteMessage(o: { language: string; firstName: string; model: string; link: string; revised?: boolean }) {
  const { firstName: n, model: m, link } = o;
  if (o.language === "mr")
    return o.revised
      ? `नमस्कार ${n}, तुमच्या ${m} च्या कोटेशनमध्ये बदल केला आहे. बदल पाहून मंजूर करा: ${link}`
      : `नमस्कार ${n}, तुमच्या ${m} ची तपासणी पूर्ण झाली आहे. दुरुस्ती आणि खर्च पाहून मंजूर करा: ${link}`;
  if (o.language === "hi")
    return o.revised
      ? `नमस्ते ${n}, आपकी ${m} के कोटेशन में बदलाव किया गया है। बदलाव देखकर मंज़ूर करें: ${link}`
      : `नमस्ते ${n}, आपकी ${m} की जांच पूरी हो गई है। मरम्मत और खर्च देखकर मंज़ूर करें: ${link}`;
  return o.revised
    ? `Hi ${n}, we've updated the quote for your ${m}. Please review and approve: ${link}`
    : `Hi ${n}, your ${m} inspection is done. Review and approve the work here: ${link}`;
}
