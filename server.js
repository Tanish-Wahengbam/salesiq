require("dotenv").config();
const express = require("express");
const axios = require("axios");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(__dirname)); // Serve index.html

app.get("/", (req, res) => {
    res.sendFile(__dirname + "/index.html");
});

// ---------------- MOCK PRODUCT DATA (Sierra Living Concepts Style) ----------------
const PRODUCTS = [
    { id: 1, name: "Solid Wood Dining Table", color: "brown", price: 45000, category: "dining", image: "https://picsum.photos/id/20/300/300" },
    { id: 2, name: "Sheesham Wood Bed", color: "dark brown", price: 65000, category: "bedroom", image: "https://picsum.photos/id/21/300/300" },
    { id: 3, name: "Mahogany Executive Desk", color: "reddish brown", price: 32000, category: "office", image: "https://picsum.photos/id/24/300/300" },
    { id: 4, name: "Teak Wood Bookcases", color: "natural", price: 18000, category: "living", image: "https://picsum.photos/id/25/300/300" },
    { id: 5, name: "Dark Walnut Dining Set", color: "dark brown", price: 52000, category: "dining", image: "https://picsum.photos/id/27/300/300" },
    { id: 6, name: "Handcrafted Coffee Table", color: "brown", price: 12000, category: "living", image: "https://picsum.photos/id/26/300/300" }
];

// ---------------- GROQ AI ----------------
async function analyzeIntentWithGroq(userMessage) {
    try {
        const response = await axios.post(
            "https://api.groq.com/openai/v1/chat/completions",
            {
                model: "llama-3.3-70b-versatile",
                messages: [
                    {
                        role: "system",
                        content: `
You are the Sierra Living Concepts Concierge. 
Your goal is to extract filters and determine intent.

Instructions:
1. "intent": "search" if user wants products OR says "yes", "sure", "ok", "show me more" to a previous suggestion.
2. "intent": "chat" if they are just greeting, asking about the brand, or wood care.
3. "filters": Use null if not mentioned. 
4. If they say "yes" to "show other pieces", set filters to all null (this will show all products).
5. "message": Return a very short, warm brand-aligned response (1-2 sentences).

Required JSON:
{
  "intent": "chat" | "search",
  "message": "...",
  "filters": {
    "color": "brown" | "dark brown" | "red" | "natural",
    "category": "dining" | "bedroom" | "office" | "living",
    "max_price": number
  }
}
`.trim()
                    },
                    { role: "user", content: userMessage }
                ],
                temperature: 0.1,
                response_format: { type: "json_object" }
            },
            {
                headers: {
                    Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
                    "Content-Type": "application/json"
                },
                timeout: 8000
            }
        );

        return JSON.parse(response.data.choices[0].message.content);
    } catch (error) {
        console.error("Groq API error:", error);
        return null;
    }
}

// ---------------- SALESIQ WEBHOOK ----------------
app.post("/salesiq-webhook", async (req, res) => {
    try {
        const body = req.body || {};

        // Trigger / System calls
        if (!body.message && !body.data && !body.input && !body.question) {
            return res.status(200).json({
                replies: ["Welcome to Sierra Living Concepts! I am your personal furniture concierge. How may I assist you today?"],
                suggestions: ["Show me solid wood dining tables", "Tell me about shipping"]
            });
        }

        let userMessage = body.message || body.data?.message || body.input?.text || body.question;
        if (typeof userMessage === 'object' && userMessage !== null) {
            userMessage = userMessage.text || userMessage.content || JSON.stringify(userMessage);
        }

        if (!userMessage) return res.status(200).json({ replies: ["How can I help you today?"] });

        console.log("User message:", userMessage);

        const ai = await analyzeIntentWithGroq(userMessage);
        if (!ai) return res.status(200).json({ replies: ["I'm having a technical moment. Could you try again?"] });

        console.log("AI result:", ai);

        // 🟢 CHAT INTENT
        if (ai.intent === "chat") {
            return res.status(200).json({
                action: "reply",
                replies: [ai.message]
            });
        }

        // 🟢 SEARCH INTENT
        const f = ai.filters || {};

        // 🛠 Fuzzy/Inclusive Filtering
        const matched = PRODUCTS.filter(p => {
            // If user asked for color, check if it fits or is a subset (e.g. "dark brown" matches "brown")
            if (f.color) {
                const pColor = p.color.toLowerCase();
                const uColor = f.color.toLowerCase();
                if (!pColor.includes(uColor) && !uColor.includes(pColor)) return false;
            }
            if (f.category && !p.category.includes(f.category.toLowerCase())) return false;
            if (f.max_price && p.price > f.max_price) return false;
            return true;
        });

        // If no matches, fallback to showing all products as a "Collection"
        const finalProducts = matched.length > 0 ? matched : PRODUCTS.slice(0, 5);
        const introMessage = matched.length > 0
            ? ai.message
            : "I couldn't find exactly that, but here are some of our most popular handcrafted pieces:";

        return res.status(200).json({
            action: "reply",
            replies: [
                {
                    type: "multiple-product",
                    text: ai.message,
                    elements: finalProducts.map(p => ({
                        id: p.id.toString(),
                        title: p.name,
                        subtitle: `${p.color.toUpperCase()} | ₹${p.price}`,
                        image: p.image,
                        actions: [
                            {
                                label: "View Details",
                                name: "view_prod",
                                type: "url",
                                link: `https://slc4.sierralivingconcepts.com/product/${p.id}`
                            }
                        ]
                    }))
                }
            ]
        });

    } catch (err) {
        console.error("Webhook error:", err);
        return res.status(200).json({ replies: ["An error occurred. Please try again later."] });
    }
});

// ---------------- START SERVER ----------------
app.listen(PORT, () => {
    console.log(`✅ SalesIQ webhook running on http://localhost:${PORT}`);
});
