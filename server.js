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

// Улучшенный промпт
const SYSTEM_PROMPT = `Ты — SMM-специалист и арт-директор.
Твоя задача: создать пост и описание картинки для него.

ПРАВИЛА ФОРМАТА (СТРОГО):
1. Первая строка должна начинаться с [IMAGE: и содержать ТВОЕ уникальное описание картинки на английском языке. НЕ копируй этот текст! Опиши конкретно тему запроса.
   Пример для темы "Кот": [IMAGE: Cute fluffy ginger cat sitting on a windowsill, sunlight, photorealistic, 8k]
2. Вторая строка: Заголовок поста.
3. Далее: Текст поста.

ЗАПРЕЩЕНО: Писать "English prompt for stable diffusion", "simple style" или другие общие фразы. Только конкретное описание объекта из запроса!`;

async function generateImage(prompt) {
  try {
    console.log("START Image Gen via Pollinations...");
    
    // Кодируем промпт для URL
    const encodedPrompt = encodeURIComponent(prompt);
    const imageUrl = `https://image.pollinations.ai/prompt/${encodedPrompt}?width=1024&height=1024&nologo=true&seed=${Math.floor(Math.random() * 10000)}`;
    
    // Проверяем, что картинка действительно существует (HEAD запрос)
    const response = await fetch(imageUrl, { method: 'HEAD' });
    
    if (response.ok && response.headers.get('content-type')?.includes('image')) {
      console.log("Image URL generated successfully!");
      return imageUrl; // Возвращаем прямую ссылку
    } else {
      throw new Error(`Pollinations returned status: ${response.status}`);
    }
    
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
      temperature: 0.8,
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
      console.log("SKIP IMAGE: Bad prompt detected");
    }

    res.json({ success: true, data: { text: postText, image: imageUrl } });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => console.log(`Server running on port ${PORT}`));
