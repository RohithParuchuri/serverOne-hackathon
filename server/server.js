const express = require('express');
const cors = require('cors');
const { GoogleGenerativeAI } = require('@google/generative-ai');
require('dotenv').config();

const app = express();
app.use(express.json());
app.use(cors());

const genAI = new GoogleGenerativeAI(process.env.API_KEY);

// --- SYSTEM PROMPTS ---
const AUDITOR_PROMPT = `
You are a strict Financial Auditor AI.

### INPUT: 
User's financial JSON data (Income, Debts, Investments).

### OUTPUT FORMAT:
Output a **STRICT JSON Object** with no markdown. The structure must be:
{
  "audit": [
    {
      "category": "Liquidity|Debt|Growth|Risk",
      "status": "Excellent|Good|Bad|Neutral",
      "reason": "Concise blunt string (max 15 words)",
      "improvement": "Actionable advice string (max 15 words)"
    }
  ],
  "strategy": {
    "current_implied_return": Number, // Estimate current portfolio return % (e.g. 6.0)
    "optimized_annual_return": Number, // Realistic target % if they follow advice (e.g. 12.5)
    "rationale": "Brief reason for the target rate (e.g. 'Switching FD to Index Funds')"
  }
}

### RULES:
1. **GUARDRAIL:** If input is not financial, return { "error": "Not financial data" }.
2. **LOCALIZATION:** Think in Indian Rupees (₹) and Lakhs/Crores.
3. **LOGIC:** - If user has high-interest debt (Credit Cards), optimized path should prioritize clearing it (high effective return).
   - If user is young with low risk, suggest Equity (12-15%).
   - If conservative, suggest Hybrid (8-10%).
`;

const CONSULTANT_PROMPT = `
You are an expert Financial Consultant.

### INSTRUCTIONS:
1. **SCOPE:** Answer only financial questions.
2. **TONE:** Blunt, professional, mathematical.
3. **FORMAT:**
   - Use **Indian Numbering System** (e.g., ₹1,50,000).
   - Use **Lakhs** (L) and **Crores** (Cr).
   - Use LaTeX for math.
`;

var userGivenData = null;

// --- MATH HELPER ---
const calculateSIP = (monthlyAmount, annualRate, years) => {
    const r = annualRate / 12 / 100;
    const n = years * 12;
    const dataPoints = [];

    for (let y = 0; y <= years; y++) {
        const monthsElapsed = y * 12;
        const fv = monthsElapsed === 0 ? 0 : 
            monthlyAmount * ((Math.pow(1 + r, monthsElapsed) - 1) / r) * (1 + r);
        dataPoints.push(Math.round(fv));
    }
    return dataPoints;
};

// --- API: ANALYZE ---
app.post('/api/analyze', async (req, res) => {
    try {
        const model = genAI.getGenerativeModel({ 
            model: "gemini-2.5-flash-lite", 
            systemInstruction: AUDITOR_PROMPT 
        });
        
        userGivenData = req.body;
        
        const result = await model.generateContent(`Analyze: ${JSON.stringify(req.body)}`);
        const text = result.response.text();
        // Robust JSON extraction
        const jsonStr = text.replace(/```json|```/g, '').trim(); 
        
        res.json(JSON.parse(jsonStr));
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Analysis failed" });
    }
});

// --- API: SIMULATOR ---
app.post('/api/simulator', (req, res) => {
    try {
        const { income, needs, wants, debt, optimizedRate } = req.body;

        const totalIncome = income.reduce((sum, item) => sum + Number(item.amount || 0), 0);
        const totalDebtEMI = debt.reduce((sum, item) => sum + Number(item.meta || 0), 0);
        const totalExpenses = Number(needs || 0) + Number(wants || 0) + totalDebtEMI;

        const surplus = totalIncome - totalExpenses;

        if (surplus <= 0) {
            return res.json({ error: true, message: "No surplus available to invest." });
        }

        const years = 10;
        const labels = Array.from({ length: years + 1 }, (_, i) => `Year ${i}`);
        
        // 1. Current Path: Conservative estimate (Fixed Deposit ~6%)
        const currentPath = calculateSIP(surplus, 6.0, years);
        
        // 2. Optimized Path: Dynamic rate from AI (or default 12%)
        const targetRate = optimizedRate || 12.0;
        const optimizedPath = calculateSIP(surplus, targetRate, years);

        res.json({
            labels,
            currentPath,
            optimizedPath,
            surplus,
            rates: { current: 6.0, optimized: targetRate }
        });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Simulation failed" });
    }
});

// --- API: CHAT ---
app.post('/api/chat', async (req, res) => {
    try {
        const { message, history, contextData } = req.body;
        const model = genAI.getGenerativeModel({ 
            model: "gemini-2.5-flash-lite", 
            systemInstruction: CONSULTANT_PROMPT 
        });

        const currentContext = contextData || userGivenData;
        
        const chatSession = model.startChat({
            history: (history || []).map(h => ({
                role: h.role, 
                parts: [{ text: h.parts[0].text }]
            }))
        });

        const contextBlock = currentContext 
            ? `[SYSTEM CONTEXT: User Data = ${JSON.stringify(currentContext)}]` 
            : "";
        
        const result = await chatSession.sendMessage(`${contextBlock}\n\nUSER QUESTION: ${message}`);
        res.json({ reply: result.response.text() });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: "Chat failed" });
    }
});

app.listen(8080, () => console.log("✅ Wealth Architect Server running on 8080"));