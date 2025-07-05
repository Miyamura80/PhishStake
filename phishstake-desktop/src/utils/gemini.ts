import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";
import * as fs from 'fs';
import * as path from 'path';

dotenv.config();

const apiKey: string = process.env.GEMINI_API_KEY || ""; 

if (!apiKey) {
  throw new Error("GEMINI_API_KEY is missing");
}

const ai = new GoogleGenAI({ apiKey });

export type AnalysisResult = {
  reportId: string;
  threatDetected: boolean;
  threatType?: string;
  confidenceScore: number;
  details: string;
};

export async function runGemini(prompt: string): Promise<string> {
  const response = await ai.models.generateContent({
    model: 'gemini-2.0-flash',
    contents: prompt,
  });
  return response.text || "No response generated";
}

export async function runGeminiStructured(prompt: string): Promise<AnalysisResult[]> {
  const schema = {
    type: Type.ARRAY,
    items: {
      type: Type.OBJECT,
      properties: {
        reportId: { type: Type.STRING },
        threatDetected: { type: Type.BOOLEAN },
        threatType: { type: Type.STRING },
        confidenceScore: { type: Type.NUMBER },
        details: { type: Type.STRING },
      },
      required: ["reportId", "threatDetected", "confidenceScore", "details"],
    },
  };

  const response = await ai.models.generateContent({
    model: 'gemini-2.0-flash',
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: schema,
    },
  });

  return JSON.parse(response.text || "[]");
}

function loadPhishingPatterns(): any {
  try {
    const patternsPath = path.join(__dirname, '../report_id.json');
    const patternsContent = fs.readFileSync(patternsPath, 'utf8');
    return JSON.parse(patternsContent);
  } catch (error) {
    console.error('Error loading phishing patterns:', error);
    return { patterns: [] };
  }
}

export async function analyzeImageStructured(imageData: string, reportId: string, customPrompt?: string): Promise<AnalysisResult[]> {
  try {
    const base64Data = imageData.replace(/^data:image\/[a-z]+;base64,/, '');
    const patterns = loadPhishingPatterns();
    
    const enhancedPrompt = customPrompt || `
Analyze this screenshot for security threats and phishing attempts. Use the following known phishing patterns to help with your analysis:

${JSON.stringify(patterns, null, 2)}

Focus on:
1. URL analysis (suspicious domains, typos, URL shorteners)
2. Login forms that might be impersonating legitimate services
3. Fake security warnings or system alerts
4. Email phishing indicators
5. Download prompts or suspicious attachments
6. Social engineering attempts
7. Visual inconsistencies or poor design quality

Tag the output with reportId "${reportId}". Provide a confidence score from 0-100 and detailed analysis.
`;

    const schema = {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          reportId: { type: Type.STRING },
          threatDetected: { type: Type.BOOLEAN },
          threatType: { type: Type.STRING },
          confidenceScore: { type: Type.NUMBER },
          details: { type: Type.STRING },
        },
        required: ["reportId", "threatDetected", "confidenceScore", "details"],
      },
    };

    const response = await ai.models.generateContent({
      model: 'gemini-2.0-flash',
      contents: [
        {
          role: 'user',
          parts: [
            { text: enhancedPrompt },
            { inlineData: { mimeType: 'image/jpeg', data: base64Data } }
          ]
        }
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: schema,
      },
    });

    return JSON.parse(response.text || "[]");
  } catch (error) {
    console.error("Error analyzing image with structured output:", error);
    return [{
      reportId,
      threatDetected: false,
      confidenceScore: 0,
      details: `Error analyzing image: ${error instanceof Error ? error.message : 'Unknown error'}`
    }];
  }
}

export async function analyzeImage(imageData: string, prompt: string = "Analyze this screenshot for potential security threats or phishing attempts."): Promise<string> {
  try {
    // Remove data:image/jpeg;base64, prefix if present
    const base64Data = imageData.replace(/^data:image\/[a-z]+;base64,/, '');
    
    const response = await ai.models.generateContent({
      model: 'gemini-2.0-flash',
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: 'image/jpeg',
                data: base64Data
              }
            }
          ]
        }
      ]
    });
    
    return response.text || "No analysis generated";
  } catch (error) {
    console.error("Error analyzing image:", error);
    return `Error analyzing image: ${error instanceof Error ? error.message : 'Unknown error'}`;
  }
} 