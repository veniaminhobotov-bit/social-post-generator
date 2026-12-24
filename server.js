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

console.log("HF_TOKEN loaded:", HF_TOKEN ? "YES (starts with " + HF_TOKEN.substring(0,5) + "...)" : "NO");

const MODEL_URL = "https://api-inference.huggingface.co/models/runwayml/stable-diffusion-v1-5";

const SYSTEM_PROMPT = `Ты — SMM-специалист. 
КРИТИЧЕСКИ ВАЖНО: Твой ответ ДОЛЖЕН начинаться СТРОГО с этой строки:
[IMAGE: English prompt for stable diffusion v1.5, simple style, clear subject, high quality]
Затем идет заголовок поста.
Затем текст поста.
Никаких вступлений типа "Конечно". Сразу начинай с [IMAGE:`;

async function generateImage(prompt) {
  if (!HF_TOKEN) {
    console.log("SKIP IMAGE: No HF_TOKEN");
    return null;
  }
  try {
    console.log("START Image Gen for prompt:", prompt.substring(0, 50) + "...");
    
    // Первый запрос
    let response = await fetch(MODEL_URL, {
      headers: { Authorization: `Bearer ${HF_TOKEN}`, "Content-Type": "application/json" },
      method: "POST",
      body: JSON.stringify({ inputs: prompt }),
    });

    // Если модель загружается (503), ждем и пробуем снова
    if (response.status === 503) {
      console.log("Model loading (503), waiting 20s...");
      await new Promise(r => setTimeout(r, 20000));
      
      response = await fetch(MODEL_URL, {
        headers: { Authorization: `Bearer ${HF_TOKEN}`, "Content-Type": "application/json" },
        method: "POST",
        body: JSON.stringify({ inputs: prompt }),
      });
    }

    if (!response.ok) {
      throw new Error(`HF API Error: ${response.status} ${response.statusText}`);
    }

    const buffer = await response.arrayBuffer();
    const base64 = Buffer.from(buffer).toString('base64');
    console.log("Image generated successfully!");
    return `data:image/png;base64,${base64}`;
    
  } catch (e) {
    console.error("Image gen FAILED:", e.message);
    return null;
  }
}

app.post('/api/generate', async (req, res) => {
  try {
    const { topic, platform, tone } = req.body;
    console.log(`Request: ${topic} | ${platform} | ${tone}`);
    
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
    console.log("AI Response start:", aiResponse.substring(0, 100));

    let imagePrompt = "", postText = aiResponse;

    // Парсинг
    if (aiResponse.includes('[IMAGE:')) {
      const start = aiResponse.indexOf('[IMAGE:') + 7;
      const end = aiResponse.indexOf(']', start);
      if (end !== -1) {
        imagePrompt = aiResponse.substring(start, end).trim();
        postText = aiResponse.substring(end + 1).trim();
        console.log("Extracted Image Prompt:", imagePrompt);
      } else {
        console.log("ERROR: Found [IMAGE: but no closing ]");
      }
    } else {
      console.log("WARNING: No [IMAGE:] tag found in AI response!");
    }

    // Генерация картинки
    let imageUrl = null;
    if (imagePrompt) {
      imageUrl = await generateImage(imagePrompt);
    }

    res.json({ success: true, data: { text: postText, image: imageUrl } });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => console.log(`Server running on port ${PORT}`));
