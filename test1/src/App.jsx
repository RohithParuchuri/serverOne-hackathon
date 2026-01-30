import { useState, useRef, useEffect } from 'react';
import axios from 'axios';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import './App.css';

// --- CHART JS IMPORTS ---
import { Line } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend);

// --- UTILS: INDIAN FORMATTER ---
// Converts 100000 -> 1,00,000
const formatIN = (num) => {
  if (!num) return '0';
  return Number(num).toLocaleString('en-IN');
};

const estimate = (name, category) => {
  const n = name.toLowerCase();
  if (category === 'income') return { meta: n.match(/freelance|crypto|trade/) ? 'High' : 'Low' };
  const rates = { crypto: 30, stock: 15, gold: 11, fd: 7, credit: 36, home: 8.5, car: 9.5, personal: 12 };
  const match = Object.keys(rates).find(k => n.includes(k));
  return match ? { rate: rates[match] } : { rate: category === 'debt' ? 11.0 : 12.0 };
};

// --- COMPONENT: SIMULATOR CHART ---
const SimulatorChart = ({ data }) => {
  if (!data) return null;

  const chartData = {
    labels: data.labels,
    datasets: [
      {
        label: `Current Path (${data.rates.current}%)`,
        data: data.currentPath,
        borderColor: '#95a5a6',
        backgroundColor: 'rgba(149, 165, 166, 0.2)',
        tension: 0.3,
        borderDash: [5, 5], // Dashed line for current
      },
      {
        label: `AI Optimized Path (${data.rates.optimized}%)`,
        data: data.optimizedPath,
        borderColor: '#2ecc71',
        backgroundColor: 'rgba(46, 204, 113, 0.2)',
        tension: 0.3,
        borderWidth: 3,
      },
    ],
  };

  const options = {
    responsive: true,
    plugins: {
      legend: { position: 'top' },
      title: { display: true, text: '10-Year Wealth Projection (₹)' },
      tooltip: {
        callbacks: {
          label: (ctx) => ` ₹${formatIN(ctx.raw)}` // Tooltip formatting
        }
      }
    },
    scales: {
      y: {
        ticks: {
          callback: (value) => '₹' + formatIN(value) // Y-Axis formatting
        }
      }
    }
  };

  return (
    <div className="card chart-card">
      <Line data={chartData} options={options} />
      <div className="chart-stats">
        <p>Monthly Surplus: <strong>₹{formatIN(data.surplus)}</strong></p>
        <p className="highlight">
           Potential Extra Wealth: ₹{formatIN(data.optimizedPath[10] - data.currentPath[10])}
        </p>
      </div>
    </div>
  );
};

// --- COMPONENT: SECTION ---
const Section = ({ title, icon, list, onAdd, onRemove, type }) => {
  const [inpt, setInpt] = useState({ name: '', amount: '', meta: '', rate: '' });

  const handleAdd = () => {
    if (!inpt.name || !inpt.amount) return;
    onAdd({ ...inpt, id: Date.now() });
    setInpt({ name: '', amount: '', meta: '', rate: '' });
  };

  return (
    <div className="card">
      <div className="section-header"><h3>{icon} {title}</h3></div>
      <div className="list-container">
        {list.map((item, idx) => (
          <div key={item.id} className="list-item">
            <strong>{item.name}</strong>
            <span className="mono">₹{formatIN(item.amount)}</span>
            <span className="text-muted">
              {type === 'income' ? item.meta : `${item.rate}% / ₹${formatIN(item.meta)}`}
            </span>
            <button onClick={() => onRemove(idx)} className="btn-remove">&times;</button>
          </div>
        ))}
      </div>
      <div className="input-row">
        <input placeholder="Name" value={inpt.name} onChange={e => setInpt({...inpt, name: e.target.value})} />
        <input type="number" placeholder="Amt" value={inpt.amount} onChange={e => setInpt({...inpt, amount: e.target.value})} />
        {type === 'income' ? (
          <select value={inpt.meta} onChange={e => setInpt({...inpt, meta: e.target.value})}>
            <option value="">Stability</option><option value="Low">Low</option><option value="High">High</option>
          </select>
        ) : (
          <>
            <input type="number" placeholder={type === 'invest' ? 'SIP' : 'EMI'} value={inpt.meta} onChange={e => setInpt({...inpt, meta: e.target.value})} className="input-small"/>
            <input type="number" placeholder="%" value={inpt.rate} onChange={e => setInpt({...inpt, rate: e.target.value})} className="input-tiny" />
          </>
        )}
        <button onClick={() => setInpt(p => ({...p, ...estimate(p.name, type)}))} className="btn-icon" title="Auto">✨</button>
        <button onClick={handleAdd} className="btn-add">+</button>
      </div>
    </div>
  );
};

// --- MAIN APP ---
export default function App() {
  const [data, setData] = useState({ income: [], invest: [], debt: [], needs: '', wants: '', brainDump: '' });
  const [auditReport, setAuditReport] = useState(null); // Stores Audit array
  const [strategy, setStrategy] = useState(null); // Stores AI Strategy (rates)
  const [simData, setSimData] = useState(null);
  const [chatHistory, setChatHistory] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingChat, setLoadingChat] = useState(false);
  const chatEndRef = useRef(null);

  const updateList = (key, item, isAdd = true) => 
    setData(p => ({ ...p, [key]: isAdd ? [...p[key], item] : p[key].filter((_, i) => i !== item) }));

  useEffect(() => chatEndRef.current?.scrollIntoView({ behavior: "smooth" }), [chatHistory]);

  const handleAnalyze = async () => {
    setLoading(true);
    try {
      const res = await axios.post('http://localhost:8080/api/analyze', data);
      // Backend now returns { audit: [], strategy: {} }
      if (res.data.audit) {
        setAuditReport(res.data.audit);
        setStrategy(res.data.strategy);
      } else {
        // Fallback for old/flat structure if any
        setAuditReport(res.data); 
      }
    } catch (e) { alert("Analysis Failed"); }
    setLoading(false);
  };

  const handleSimulate = async () => {
    try {
      // Pass the AI's optimized rate if it exists
      const payload = { 
        ...data, 
        optimizedRate: strategy?.optimized_annual_return || 12 
      };
      
      const res = await axios.post('http://localhost:8080/api/simulator', payload);
      if (res.data.error) {
        alert(res.data.message);
      } else {
        setSimData(res.data);
      }
    } catch (e) { alert("Simulator Failed"); }
  };

  const sendChat = async () => {
    setLoadingChat(true);
    if (!chatInput.trim()) return;
    const userMsg = { role: "user", parts: [{ text: chatInput }] };
    setChatHistory(p => [...p, userMsg]);
    setChatInput('');
    
    try {
      const res = await axios.post('http://localhost:8080/api/chat', { 
        message: userMsg.parts[0].text, 
        history: chatHistory, 
        contextData: data 
      });
      setChatHistory(p => [...p, { role: "model", parts: [{ text: res.data.reply }] }]);
    } catch (e) { alert("Chat Offline"); }
    setLoadingChat(false);
  };

  const sections = [
    { key: 'income', title: 'Income Streams', icon: '💰', type: 'income' },
    { key: 'invest', title: 'Investments', icon: '📈', type: 'invest' },
    { key: 'debt',   title: 'Liabilities', icon: '💳', type: 'debt' }
  ];

  return (
    <div className="app-container">
      <h1 className="hero-title">Wealth Architect <span className="pro-badge">PRO</span></h1>
      
      {/* 1. INPUTS */}
      <div className="grid-container">
        {sections.map(s => (
          <Section key={s.key} {...s} list={data[s.key]} onAdd={i => updateList(s.key, i)} onRemove={idx => updateList(s.key, idx, false)} />
        ))}
      </div>

      <div className="grid-small">
        <div className="card">
          <h3>📉 Monthly Outflow</h3>
          <div className="flex-col">
            <input type="number" placeholder="Needs (Rent, Food)" value={data.needs} onChange={e => setData({...data, needs: e.target.value})} />
            <input type="number" placeholder="Wants (Travel, Fun)" value={data.wants} onChange={e => setData({...data, wants: e.target.value})} />
          </div>
        </div>
        <div className="card">
          <h3>🧠 Brain Dump</h3>
          <textarea value={data.brainDump} onChange={e => setData({...data, brainDump: e.target.value})} placeholder="Specific financial goals..." />
        </div>
      </div>

      <div className="action-bar">
        <button onClick={handleAnalyze} disabled={loading} className="btn-generate">
          {loading ? 'Analyzing...' : 'Generate Audit Report 🚀'}
        </button>
        {/* Only show Simulator if Analysis is done (to ensure we have Optimized Rate) */}
        {auditReport && (
            <button onClick={handleSimulate} className="btn-simulate">
                Show "What-If" Simulation 🔮
            </button>
        )}
      </div>

      {/* 2. RESULTS */}
      {strategy && (
         <div className="strategy-banner">
            <span>🎯 <strong>AI Strategy:</strong> Target <strong>{strategy.optimized_annual_return}%</strong> return. {strategy.rationale}</span>
         </div>
      )}

      {auditReport && <div className="results-grid">
        {auditReport.map((r, i) => (
          <div key={i} className={`card result-card ${r.status.toLowerCase()}`}>
            <h4>{r.category} <span className="badge">{r.status}</span></h4>
            <p>{r.reason}</p>
            <div className="tip">💡 {r.improvement}</div>
          </div>
        ))}
      </div>}

      {/* 3. CHART */}
      {simData && <SimulatorChart data={simData} />}

      {/* 4. CHAT */}
      <div className="chat-section">
        <h2 className="chat-title">💬 AI Financial Consultant</h2>
        <div className="chat-window">
          {chatHistory.map((m, i) => (
            <div key={i} className={`chat-bubble ${m.role}`}>
              <ReactMarkdown 
                remarkPlugins={[remarkGfm, remarkMath]} 
                rehypePlugins={[rehypeKatex]}
                components={{ table: ({node, ...props}) => <table className="chat-table" {...props} /> }}
              >
                {m.parts[0].text}
              </ReactMarkdown>
            </div>
          ))}
          <div ref={chatEndRef} />
        </div>
        <div className="chat-input-area">
          <input 
            value={chatInput} 
            onChange={e => setChatInput(e.target.value)} 
            onKeyDown={e => e.key === 'Enter' && sendChat()} 
            placeholder="Ask specific questions..." 
          />
          <button onClick={sendChat} disabled={loadingChat}>Send</button>
        </div>
      </div>
    </div>
  );
}