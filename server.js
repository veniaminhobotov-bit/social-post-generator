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

console.log("HF_TOKEN loaded:", HF_TOKEN ? "YES" : "NO");

// Улучшенный промпт: запрещаем копировать инструкцию
const SYSTEM_PROMPT = `Ты — SMM-специалист и арт-директор.
Твоя задача: создать пост и описание картинки для него.

ПРАВИЛА ФОРМАТА (СТРОГО):
1. Первая строка должна начинаться с [IMAGE: и содержать ТВОЕ уникальное описание картинки на английском языке. НЕ копируй этот текст! Опиши конкретно тему запроса.
   Пример для темы "Кот": [IMAGE: Cute fluffy ginger cat sitting on a windowsill, sunlight, photorealistic, 8k]
2. Вторая строка: Заголовок поста.
3. Далее: Текст поста.

ЗАПРЕЩЕНО: Писать "English prompt for stable diffusion", "simple style" или другие общие фразы. Только конкретное описание объекта из запроса!`;

async function generateImage(prompt) {
  if (!HF_TOKEN) return null;
  try {
    console.log("START Image Gen...");
    
    // Используем AbortController для таймаута (Render free tier limit ~60s)
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000); // 45 сек таймаут

    let response = await fetch("https://api-inference.huggingface.co/models/runwayml/stable-diffusion-v1-5", {
      headers: { Authorization: `Bearer ${HF_TOKEN}`, "Content-Type": "application/json" },
      method: "POST",
      body: JSON.stringify({ inputs: prompt }),
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    // Обработка "спящей" модели
    if (response.status === 503) {
      console.log("Model loading (503), waiting 20s...");
      await new Promise(r => setTimeout(r, 20000));
      
      const retryController = new AbortController();
      const retryTimeout = setTimeout(() => retryController.abort(), 40000);
      
      response = await fetch("https://api-inference.huggingface.co/models/runwayml/stable-diffusion-v1-5", {
        headers: { Authorization: `Bearer ${HF_TOKEN}`, "Content-Type": "application/json" },
        method: "POST",
        body: JSON.stringify({ inputs: prompt }),
        signal: retryController.signal
      });
      clearTimeout(retryTimeout);
    }

    if (!response.ok) throw new Error(`HF API Error: ${response.status}`);

    const buffer = await response.arrayBuffer();
    console.log("Image generated successfully!");
    return `data:image/png;base64,${Buffer.from(buffer).toString('base64')}`;
    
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
        { role: "user", content: `Тема: "${topic}". Площадка: ${platform}. Тон: ${tone}. Создай пост.` }
      ],
      model: "openai/gpt-oss-120b",
      temperature: 0.8, // Чуть выше температура для креативности
      max_tokens: 600
    });

    const aiResponse = completion.choices[0].message.content;
    let imagePrompt = "", postText = aiResponse;

    // Парсинг
    if (aiResponse.includes('[IMAGE:')) {
      const start = aiResponse.indexOf('[IMAGE:') + 7;
      const end = aiResponse.indexOf(']', start);
      if (end !== -1) {
        imagePrompt = aiResponse.substring(start, end).trim();
        postText = aiResponse.substring(end + 1).trim();
        console.log("Extracted Prompt:", imagePrompt);
      }
    } else {
      console.log("WARNING: No [IMAGE:] tag found!");
    }

    // Генерация картинки
    let imageUrl = null;
    if (imagePrompt && !imagePrompt.includes("English prompt for stable diffusion")) {
      imageUrl = await generateImage(imagePrompt);
    } else {
      console.log("SKIP IMAGE: Bad prompt detected (model copied instruction)");
    }

    res.json({ success: true, data: { text: postText, image: imageUrl } });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => console.log(`Server running on port ${PORT}`));
