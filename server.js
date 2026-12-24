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

// Более строгий промпт, чтобы GPT ТОЧНО выдавал [IMAGE: ...]
const SYSTEM_PROMPT = `Ты — SMM-специалист и арт-директор. 
ОБЯЗАТЕЛЬНЫЙ ФОРМАТ ОТВЕТА (нарушение запрещено):
Строка 1: [IMAGE: Detailed English prompt for Stable Diffusion XL. Subject, style, lighting, 8k, photorealistic].
Строка 2: Заголовок поста.
Строка 3+: Текст поста.

Правила текста: Живой русский язык, без штампов. Instagram - эмодзи/хештеги. Telegram - лично. ВК - структурировано.`;

async function generateImage(prompt) {
  if (!HF_TOKEN) {
    console.log("HF_TOKEN not found!");
    return null;
  }
  
  // Пробуем 2 раза, так как бесплатный API часто падает с 503
  for (let i = 0; i < 2; i++) {
    try {
      console.log(`Attempting image generation (try ${i+1})...`);
      const response = await fetch("https://api-inference.huggingface.co/models/stabilityai/stable-diffusion-xl-base-1.0", {
        headers: { 
          Authorization: `Bearer ${HF_TOKEN}`,
          "Content-Type": "application/json" 
        },
        method: "POST",
        body: JSON.stringify({ inputs: prompt }),
      });

      if (response.status === 503) {
        console.log("Model is loading, waiting 10s...");
        await new Promise(r => setTimeout(r, 10000)); // Ждем 10 сек
        continue; // Пробуем снова
      }

      if (!response.ok) throw new Error(`HF API Error: ${response.status}`);
      
      const buffer = await response.arrayBuffer();
      return `data:image/png;base64,${Buffer.from(buffer).toString('base64')}`;
      
    } catch (e) {
      console.error("Image gen error:", e.message);
      if (i === 1) return null; // Если второй раз не вышло - сдаемся
    }
  }
  return null;
}

app.post('/api/generate', async (req, res) => {
  try {
    const { topic, platform, tone } = req.body;
    
    const completion = await groq.chat.completions.create({
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Тема: "${topic}". Площадка: ${platform}. Тон: ${tone}. Создай пост.` }
      ],
      model: "openai/gpt-oss-120b",
      temperature: 0.7,
      max_tokens: 600
    });

    const aiResponse = completion.choices[0].message.content;
    let imagePrompt = "", postText = aiResponse;

    // Парсинг ответа
    if (aiResponse.includes('[IMAGE:')) {
      const start = aiResponse.indexOf('[IMAGE:') + 7;
      const end = aiResponse.indexOf(']', start);
      if (end !== -1) {
        imagePrompt = aiResponse.substring(start, end).trim();
        postText = aiResponse.substring(end + 1).trim();
      }
    } else {
      console.log("Warning: No [IMAGE:] tag found in response");
    }

    let imageUrl = null;
    if (imagePrompt) {
      imageUrl = await generateImage(imagePrompt);
    }

    res.json({ success: true, data: { text: postText, image: imageUrl, prompt: imagePrompt } });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => console.log(`Server running on port ${PORT}`));
