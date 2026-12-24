const express = require('express');
const cors = require('cors');
const { Groq } = require('groq-sdk');
const path = require('path');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
const HF_TOKEN = process.env.HF_TOKEN;

const SYSTEM_PROMPT = `Ты — профессиональный SMM-специалист. Пиши живые посты на русском.
ФОРМАТ ОТВЕТА:
1. Строка [IMAGE: описание картинки на английском для нейросети].
2. Заголовок поста.
3. Текст поста.
ПРАВИЛА: Никакой воды ("В современном мире"). Для Instagram - эмодзи и хештеги. Для Telegram - лично. Для ВК - структурировано.`;

async function generateImage(prompt) {
  if (!HF_TOKEN) return null;
  try {
    const response = await fetch("https://api-inference.huggingface.co/models/stabilityai/stable-diffusion-xl-base-1.0", {
      headers: { Authorization: `Bearer ${HF_TOKEN}`, "Content-Type": "application/json" },
      method: "POST",
      body: JSON.stringify({ inputs: prompt }),
    });
    if (!response.ok) throw new Error("HF API Error");
    const buffer = await response.arrayBuffer();
    return `data:image/png;base64,${Buffer.from(buffer).toString('base64')}`;
  } catch (e) {
    console.error("Image gen failed:", e);
    return null;
  }
}

app.post('/api/generate', async (req, res) => {
  try {
    const { topic, platform, tone } = req.body;
    const completion = await groq.chat.completions.create({
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Тема: "${topic}". Площадка: ${platform}. Тон: ${tone}.` }
      ],
      model: "openai/gpt-oss-120b",
      temperature: 0.7,
      max_tokens: 600
    });

    const aiResponse = completion.choices[0].message.content;
    let imagePrompt = "", postText = aiResponse;

    if (aiResponse.includes('[IMAGE:')) {
      const start = aiResponse.indexOf('[IMAGE:') + 7;
      const end = aiResponse.indexOf(']', start);
      if (end !== -1) {
        imagePrompt = aiResponse.substring(start, end).trim();
        postText = aiResponse.substring(end + 1).trim();
      }
    }

    let imageUrl = null;
    if (imagePrompt) imageUrl = await generateImage(imagePrompt);

    res.json({ success: true, data: { text: postText, image: imageUrl } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => console.log(`Server running on port ${PORT}`));
