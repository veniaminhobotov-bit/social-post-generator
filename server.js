const express = require('express');
const cors = require('cors');
const { Groq } = require('groq-sdk');
const Replicate = require('replicate');
const path = require('path');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
const replicate = new Replicate({ auth: process.env.REPLICATE_API_TOKEN });

const SYSTEM_PROMPT = `Ты — SMM-специалист и арт-директор. 
ОБЯЗАТЕЛЬНЫЙ ФОРМАТ ОТВЕТА:
Строка 1: [IMAGE: Detailed English prompt for Stable Diffusion XL. Subject, style, lighting, 8k, photorealistic].
Строка 2: Заголовок поста.
Строка 3+: Текст поста.
Правила текста: Живой русский язык, без штампов.`;

app.post('/api/generate', async (req, res) => {
  try {
    const { topic, platform, tone } = req.body;
    
    // 1. Генерируем текст и промпт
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

    // 2. Генерируем картинку через Replicate
    let imageUrl = null;
    if (imagePrompt) {
      console.log("Generating image via Replicate...");
      const output = await replicate.run(
        "stability-ai/sdxl:39ed52f2a78e934b3ba6e2a89f5b1c712de7dfea535525255b1aa35c5565e08b",
        { input: { prompt: imagePrompt, width: 1024, height: 1024 } }
      );
      // Replicate возвращает массив URL
      imageUrl = Array.isArray(output) ? output[0] : output;
    }

    res.json({ success: true, data: { text: postText, image: imageUrl } });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => console.log(`Server running on port ${PORT}`));
