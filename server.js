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

// Используем более легкую и быструю модель v1.5
const MODEL_URL = "https://api-inference.huggingface.co/models/runwayml/stable-diffusion-v1-5";

const SYSTEM_PROMPT = `Ты — SMM-специалист. 
ОБЯЗАТЕЛЬНЫЙ ФОРМАТ:
1. [IMAGE: English prompt for stable diffusion, simple style, clear subject].
2. Заголовок.
3. Текст поста.
Пиши живо, без штампов.`;

async function generateImage(prompt) {
  if (!HF_TOKEN) return null;
  try {
    const response = await fetch(MODEL_URL, {
      headers: { 
        Authorization: `Bearer ${HF_TOKEN}`,
        "Content-Type": "application/json" 
      },
      method: "POST",
      body: JSON.stringify({ inputs: prompt }),
    });

    if (!response.ok) {
      // Если модель "спит" (503), ждем и пробуем еще раз
      if (response.status === 503) {
        console.log("Model loading, waiting 15s...");
        await new Promise(r => setTimeout(r, 15000));
        // Повторный запрос
        const retryResponse = await fetch(MODEL_URL, {
            headers: { Authorization: `Bearer ${HF_TOKEN}`, "Content-Type": "application/json" },
            method: "POST",
            body: JSON.stringify({ inputs: prompt }),
        });
        if (!retryResponse.ok) throw new Error("Retry failed");
        const buffer = await retryResponse.arrayBuffer();
        return `data:image/png;base64,${Buffer.from(buffer).toString('base64')}`;
      }
      throw new Error(`HF Error: ${response.status}`);
    }

    const buffer = await response.arrayBuffer();
    return `data:image/png;base64,${Buffer.from(buffer).toString('base64')}`;
    
  } catch (e) {
    console.error("Image gen failed:", e.message);
    return null; // Возвращаем null, но НЕ ломаем запрос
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

    // Генерируем картинку параллельно (не блокируя ответ, если что-то пойдет не так)
    let imageUrl = null;
    if (imagePrompt && HF_TOKEN) {
      imageUrl = await generateImage(imagePrompt);
    }

    // Всегда возвращаем успех, даже если картинки нет
    res.json({ success: true, data: { text: postText, image: imageUrl } });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => console.log(`Server running on port ${PORT}`));
