import type OpenAI from 'openai';
import fs from 'fs';
import path from 'path';

function getOpenAIClient(): OpenAI | null {
  let apiKey = process.env.OPENAI_API_KEY;
  try {
    const storePath = path.join(process.cwd(), '.local-db', 'integrations_settings.json');
    if (fs.existsSync(storePath)) {
      const store = JSON.parse(fs.readFileSync(storePath, 'utf-8'));
      const oai = store?.default_org?.['openai-api'];
      if (oai?.connected && oai?.config?.apiKey && oai.config.apiKey.length >= 25 && !oai.config.apiKey.includes('...')) {
        apiKey = oai.config.apiKey;
      }
    }
  } catch {}
  if (!apiKey || apiKey === 'missing-key') {
    return null;
  }
  const OpenAIClass = require('openai').default || require('openai');
  return new OpenAIClass({ apiKey });
}

function computeHeuristicLeadScore(leadData: any): { score: number; priority: string } {
  let score = 50; // base score
  const budgetStr = String(leadData.budget || leadData.value || '');
  const messageStr = String(leadData.message || leadData.description || '');

  if (budgetStr) {
    if (budgetStr.includes('50,000') || budgetStr.includes('1,00,000') || budgetStr.includes('50k')) score += 20;
    if (budgetStr.includes('5,00,000') || budgetStr === 'above_5lakh' || budgetStr.includes('Above')) score += 35;
  }

  if (messageStr.length > 50) score += 10;
  if (messageStr.length > 150) score += 15;
  if (leadData.documentAvailable) score += 10;

  score = Math.min(99, score);

  let priority = 'Medium';
  if (score >= 80) priority = 'High';
  else if (score < 50) priority = 'Low';

  return { score, priority };
}

export class AiService {
  async analyzeLead(leadData: any): Promise<{ score: number; priority: string }> {
    try {
      const openai = getOpenAIClient();
      if (!openai) {
        console.warn('OPENAI_API_KEY is not set. Generating heuristic AI score.');
        return computeHeuristicLeadScore(leadData);
      }

      const prompt = `
You are an AI assistant for a CRM system. Your task is to evaluate a new lead and assign a score (0 to 100) and a priority (Low, Medium, High).
Analyze the following lead details:
- Message/Description: ${leadData.message || 'N/A'}
- Project Type: ${leadData.projectType || 'N/A'}
- Budget: ${leadData.value || leadData.budget || 'N/A'}
- Document Attached: ${leadData.documentAvailable ? 'Yes' : 'No'}
- Document Name: ${leadData.documentName || 'N/A'}

Criteria for Scoring (0-100):
- Higher budget indicates a higher score.
- Detailed message indicates a higher score.
- Document attached indicates higher intent and higher score.
- Specific project type indicates higher score.

Criteria for Priority:
- High: High score (> 75) or very urgent/lucrative project.
- Medium: Moderate score (40 - 75).
- Low: Low score (< 40) or spam/vague request.

Return ONLY a JSON object with two fields: "score" (number) and "priority" (string: "Low", "Medium", or "High"). Do not include any other text or markdown formatting.
      `;

      const response = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2,
        response_format: { type: 'json_object' },
      });

      const resultText = response.choices[0].message.content?.trim();
      if (!resultText) throw new Error('Empty response from OpenAI');

      const cleaned = resultText.replace(/^```json\s*/i, '').replace(/```$/, '').trim();
      const parsed = JSON.parse(cleaned);
      return {
        score: typeof parsed.score === 'number' ? parsed.score : 0,
        priority: parsed.priority || 'Medium',
      };
    } catch (error) {
      console.error('Failed to analyze lead with AI:', error);
      // Fallback to heuristic score if AI fails
      return computeHeuristicLeadScore(leadData);
    }
  }

  async analyzeDocument(filePath: string, leadContext?: any): Promise<any> {
    let text = '';
    const ext = path.extname(filePath).toLowerCase();

    try {
      if (ext === '.pdf') {
        const { PDFParse } = require('pdf-parse');
        const dataBuffer = fs.readFileSync(filePath);
        const parser = new PDFParse({ data: dataBuffer });
        try {
          const data = await parser.getText();
          text = data.text || '';
        } finally {
          await parser.destroy();
        }
      } else if (ext === '.docx' || ext === '.doc') {
        const mammoth = require('mammoth');
        const result = await mammoth.extractRawText({ path: filePath });
        text = result.value || '';
      } else {
        text = fs.readFileSync(filePath, 'utf8');
      }
    } catch (err) {
      throw new Error('Failed to extract text from document');
    }

    if (!text || text.trim().length === 0) {
      throw new Error('Document contains no readable text');
    }

    const openai = getOpenAIClient();
    if (openai) {
      try {
        const prompt = `
You are an AI Project Requirement Analyzer for a freelance web development marketplace.
Analyze the provided project requirement document.
Extract explicit requirements and intelligently predict missing project information.
Never present predictions as confirmed client information.

Return structured JSON exactly matching this schema:
{
  "projectType": {
    "value": "string (e.g. E-Commerce Website, SaaS Application)",
    "confidence": 0-100,
    "source": "extracted | predicted"
  },
  "estimatedBudget": {
    "value": "string (e.g. ₹40,000 – ₹70,000)",
    "confidence": 0-100,
    "source": "client-mentioned | ai-estimate"
  },
  "technologies": {
    "value": ["string array"],
    "source": "client-requested | ai-recommended | mixed"
  },
  "estimatedDuration": {
    "value": "string (e.g. 4–6 weeks)",
    "confidence": 0-100,
    "source": "extracted | predicted"
  },
  "keyFeatures": ["array of 4-8 strings"],
  "leadIntent": {
    "value": "High | Medium | Low",
    "score": 0-100,
    "confidence": 0-100
  }
}

Important Rules:
- Budget must be estimated using Indian freelance development market context (in INR/₹).
- Duration must be based on project complexity.
- Lead intent must be determined from requirement clarity, business intent, scope, budget, timeline, and technical specificity.
- Do NOT hallucinate specific client requirements.

Lead Context:
- Project Type: ${leadContext?.projectType || 'N/A'}
- Budget: ${leadContext?.budget || leadContext?.value || 'N/A'}
- Message: ${leadContext?.message || 'N/A'}

Document Text:
${text.substring(0, 15000)}
        `;

        const response = await openai.chat.completions.create({
          model: 'gpt-4o-mini',
          messages: [{ role: 'system', content: prompt }],
          temperature: 0.1,
          response_format: { type: 'json_object' }
        });

        const resultText = response.choices[0].message.content?.trim();
        if (!resultText) throw new Error('Empty response from AI');

        const cleaned = resultText.replace(/^```json\s*/i, '').replace(/```$/, '').trim();
        return JSON.parse(cleaned);
      } catch (err: any) {
        console.warn('OpenAI document analysis unavailable, using local NLP text analyzer:', err?.message || err);
      }
    } else {
      console.warn('OPENAI_API_KEY is not set. Using local NLP text analyzer.');
    }

    return extractDocumentInsightsFromText(text, leadContext);
  }
}

function extractDocumentInsightsFromText(text: string, leadContext?: any) {
  const lower = text.toLowerCase();
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[•\-*▪◦→\d.)\s]+/, '').trim())
    .filter((l) => l.length >= 6 && l.length <= 120);

  // 1. Detect Technologies mentioned in document text
  const techCatalog: Array<[string, RegExp]> = [
    ['React', /\breact(\.js|js)?\b/i],
    ['Next.js', /\bnext(\.js|js)?\b/i],
    ['TypeScript', /\btypescript\b/i],
    ['JavaScript', /\bjavascript\b|\bes6\b/i],
    ['Node.js', /\bnode(\.js|js)?\b/i],
    ['Express.js', /\bexpress(\.js)?\b/i],
    ['Python', /\bpython\b/i],
    ['Django', /\bdjango\b/i],
    ['FastAPI', /\bfastapi\b/i],
    ['Java', /\bjava\b/i],
    ['Spring Boot', /\bspring\s*boot\b/i],
    ['Flutter', /\bflutter\b/i],
    ['React Native', /\breact\s*native\b/i],
    ['Tailwind CSS', /\btailwind(\s*css)?\b/i],
    ['HTML5', /\bhtml5?\b/i],
    ['CSS3', /\bcss3?\b/i],
    ['PostgreSQL', /\bpostgres(ql)?\b/i],
    ['Supabase', /\bsupabase\b/i],
    ['MongoDB', /\bmongodb\b|\bmongoose\b/i],
    ['MySQL', /\bmysql\b/i],
    ['Firebase', /\bfirebase\b/i],
    ['Redis', /\bredis\b/i],
    ['GraphQL', /\bgraphql\b/i],
    ['REST API', /\brest(ful)?\s*api(s)?\b/i],
    ['OpenAI / AI', /\bopenai\b|\bgpt\b|\bllm\b|\bmachine learning\b/i],
    ['Docker', /\bdocker\b/i],
    ['AWS', /\baws\b|\bec2\b|\bs3\b/i],
    ['Git / GitHub', /\bgit(hub)?\b/i],
    ['Razorpay / Stripe', /\brazorpay\b|\bstripe\b/i],
    ['JWT Auth', /\bjwt\b|\boauth\b/i],
  ];

  const foundTechs: string[] = [];
  for (const [label, regex] of techCatalog) {
    if (regex.test(text)) foundTechs.push(label);
  }
  const techList =
    foundTechs.length > 0
      ? foundTechs.slice(0, 8)
      : ['React', 'Node.js', 'TypeScript', 'PostgreSQL', 'Tailwind CSS'];

  // 2. Detect Project Type
  const projectTypeRules: Array<[string, RegExp, number]> = [
    ['E-Commerce Website', /\be-?commerce\b|\bshopping\s*cart\b|\bcheckout\b|\bproduct\s*catalog\b|\border\b/i, 92],
    ['SaaS Web Application', /\bsaas\b|\bmulti-?tenant\b|\bsubscription\b|\bworkspace\b|\banalytics dashboard\b/i, 90],
    ['AI-Powered Web Application', /\bai\b|\bopenai\b|\bchatbot\b|\bllm\b|\bnlp\b|\bautomation\b/i, 91],
    ['Full-Stack Web Application', /\bfull[\s-]*stack\b|\bweb\s*app(lication)?\b|\bbackend\b|\bfrontend\b|\broadmap\b/i, 90],
    ['Mobile Application', /\bmobile\s*app\b|\bandroid\b|\bios\b|\bflutter\b|\breact\s*native\b/i, 89],
    ['CRM / Management System', /\bcrm\b|\berp\b|\bmanagement\s*system\b|\badmin\s*panel\b|\binventory\b/i, 90],
    ['Booking & Reservation System', /\bbooking\b|\breservation\b|\bappointment\b|\bscheduling\b/i, 88],
    ['Portfolio / Developer Profile', /\bresume\b|\bcurriculum\s*vitae\b|\bexperience\b|\beducation\b|\bskills\b/i, 87],
  ];

  let detectedType = leadContext?.projectType || 'Full-Stack Web Application';
  let typeConfidence = leadContext?.projectType ? 90 : 84;
  let typeSource: 'extracted' | 'predicted' = leadContext?.projectType ? 'extracted' : 'predicted';
  for (const [label, regex, conf] of projectTypeRules) {
    if (regex.test(lower)) {
      detectedType = leadContext?.projectType || label;
      typeConfidence = conf;
      typeSource = 'extracted';
      break;
    }
  }

  // 3. Extract Budget or Estimate in INR
  const budgetRegex = /(?:₹|rs\.?\s*|inr\s*)(\d[\d,]*(?:\s*(?:-|to|–)\s*(?:₹|rs\.?\s*|inr\s*)?\d[\d,]*)?(?:\s*(?:k|lakh|lakhs|cr))?)/i;
  const budgetMatch = text.match(budgetRegex);
  let estimatedBudgetValue = '';
  let budgetSource: 'client-mentioned' | 'ai-estimate' = 'ai-estimate';
  let budgetConfidence = 82;

  if (budgetMatch) {
    estimatedBudgetValue = `₹${budgetMatch[1].trim()}`;
    budgetSource = 'client-mentioned';
    budgetConfidence = 92;
  } else if (leadContext?.budget && String(leadContext.budget).trim() && !String(leadContext.budget).includes('discuss')) {
    estimatedBudgetValue = String(leadContext.budget).trim();
    budgetSource = 'client-mentioned';
    budgetConfidence = 94;
  } else if (techList.length >= 6 || text.length > 3500) {
    estimatedBudgetValue = '₹75,000 – ₹1,50,000';
  } else if (techList.length >= 3 || text.length > 1200) {
    estimatedBudgetValue = '₹40,000 – ₹80,000';
  } else {
    estimatedBudgetValue = '₹25,000 – ₹50,000';
  }

  // 4. Extract Duration or Estimate Timeline
  const durationMatch = text.match(/\b(\d+(?:\s*[-–to]+\s*\d+)?\s*(?:weeks?|months?|days?))\b/i);
  let estimatedDurationValue = '';
  let durationSource: 'extracted' | 'ai-estimate' = 'ai-estimate';
  let durationConfidence = 83;

  if (durationMatch) {
    estimatedDurationValue = durationMatch[1].trim();
    durationSource = 'extracted';
    durationConfidence = 90;
  } else if (techList.length >= 6 || text.length > 3500) {
    estimatedDurationValue = '6–10 weeks';
  } else if (techList.length >= 3 || text.length > 1200) {
    estimatedDurationValue = '4–6 weeks';
  } else {
    estimatedDurationValue = '2–4 weeks';
  }

  // 5. Extract Key Features / Capabilities directly from document lines & domain signals
  const featureSignals: Array<[string, RegExp]> = [
    ['Role-Based Authentication & Security', /\bauth(entication)?\b|\blogin\b|\bjwt\b|\brbac\b|\brole\b/i],
    ['Responsive Modern UI & Component Architecture', /\bui\b|\bux\b|\bresponsive\b|\btailwind\b|\breact\b/i],
    ['RESTful API & Backend Service Layer', /\bapi\b|\bbackend\b|\bexpress\b|\bnode\b|\bserver\b/i],
    ['Relational Database Schema & Data Persistence', /\bdatabase\b|\bsql\b|\bsupabase\b|\bpostgres\b|\bmongodb\b/i],
    ['Payment Gateway & Invoice Integration', /\bpayment\b|\binvoice\b|\bstripe\b|\brazorpay\b|\bcheckout\b/i],
    ['Admin Dashboard & Analytics Reporting', /\bdashboard\b|\banalytics\b|\breport\b|\badmin\b/i],
    ['Cloud Deployment & CI/CD Pipeline', /\bdeploy\b|\bdocker\b|\bcloud\b|\baws\b|\bci\/cd\b/i],
    ['AI Workflow & Intelligent Automation', /\bai\b|\bautomation\b|\bopenai\b|\bgpt\b/i],
  ];

  const keyFeatures: string[] = [];
  for (const [feat, regex] of featureSignals) {
    if (regex.test(lower)) keyFeatures.push(feat);
  }
  if (keyFeatures.length < 4) {
    for (const line of lines) {
      if (
        line.length >= 14 &&
        line.length <= 75 &&
        !/@/.test(line) &&
        !/^https?:/i.test(line) &&
        !keyFeatures.includes(line)
      ) {
        keyFeatures.push(line);
      }
      if (keyFeatures.length >= 5) break;
    }
  }
  if (keyFeatures.length === 0) {
    keyFeatures.push(
      'Custom Responsive Frontend Interface',
      'Secure Backend API & Database Persistence',
      'Admin Management Dashboard',
      'Production Deployment & Documentation'
    );
  }

  // 6. Compute Lead Intent & Readiness Score
  let score = 62;
  if (text.length > 800) score += 10;
  if (text.length > 2500) score += 8;
  if (foundTechs.length >= 3) score += 8;
  if (budgetSource === 'client-mentioned') score += 6;
  if (durationMatch || (leadContext?.message && String(leadContext.message).length > 15)) score += 4;
  score = Math.min(96, Math.max(55, score));

  const intentValue: 'High' | 'Medium' | 'Low' = score >= 78 ? 'High' : score >= 58 ? 'Medium' : 'Low';

  return {
    projectType: {
      value: detectedType,
      confidence: typeConfidence,
      source: typeSource
    },
    estimatedBudget: {
      value: estimatedBudgetValue,
      confidence: budgetConfidence,
      source: budgetSource
    },
    technologies: {
      value: techList,
      source: foundTechs.length > 0 ? 'client-requested' : 'ai-recommended'
    },
    estimatedDuration: {
      value: estimatedDurationValue,
      confidence: durationConfidence,
      source: durationSource
    },
    keyFeatures: keyFeatures.slice(0, 6),
    leadIntent: {
      value: intentValue,
      score,
      confidence: Math.min(95, score + 2)
    }
  };
}

export const aiService = new AiService();
