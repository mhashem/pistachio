import { generateText, tool } from 'ai';
import { createOllama } from 'ollama-ai-provider-v2';
import { z } from 'zod';

const ollama = createOllama({
  baseURL: 'http://localhost:11434/api',
});

async function run() {
  try {
    const result = await generateText({
      model: ollama('deepseek-coder-v2:16b'),
      messages: [{ role: 'user', content: 'What is the weather in Tokyo?' }],
      tools: {
        get_weather: tool({
          description: 'Get weather',
          parameters: z.object({ location: z.string() }),
          execute: async ({ location }) => `Weather in ${location} is sunny`,
        }),
      },
    });
    console.log('Success:', result.text);
  } catch (error) {
    console.error('Full Error Object:');
    console.dir(error, { depth: null });
  }
}

run();
