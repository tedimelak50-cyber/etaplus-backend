require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const crypto = require('crypto');

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

mongoose.connect(process.env.MONGODB_URI)
  .then(() => console.log('✅ MongoDB Connected'))
  .catch(err => console.error('❌ MongoDB Error:', err));

const raffleSchema = new mongoose.Schema({
  title: String, description: String, image: String, price: Number,
  totalTickets: Number, soldTickets: { type: Number, default: 0 },
  status: { type: String, enum: ['active', 'completed'], default: 'active' },
  winner: { name: String, ticketNumber: String, phone: String }
});
const Raffle = mongoose.model('Raffle', raffleSchema);

const transactionSchema = new mongoose.Schema({
  raffleId: String, buyerName: String, phone: String, qty: Number,
  totalAmount: Number, txnId: String, screenshot: String,
  status: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending' },
  ticketNumbers: [String], createdAt: { type: Date, default: Date.now }
});
const Transaction = mongoose.model('Transaction', transactionSchema);

app.get('/', (req, res) => {
  res.json({ message: 'EtaPlus Backend is running!' });
});

app.get('/api/raffles', async (req, res) => {
  res.json(await Raffle.find());
});

app.post('/api/transactions', async (req, res) => {
  try {
    const { raffleId, buyerName, phone, qty, txnId, screenshot } = req.body;
    const raffle = await Raffle.findById(raffleId);
    if (!raffle || raffle.status !== 'active')
      return res.status(400).json({ error: 'እጣው አልተጀመረም' });
    if (raffle.soldTickets + qty > raffle.totalTickets)
      return res.status(400).json({ error: 'በቂ ትኬት የለም' });
    const newTxn = new Transaction({ raffleId, buyerName, phone, qty, totalAmount: qty * raffle.price, txnId, screenshot });
    await newTxn.save();
    res.json({ success: true, message: 'ጥያቄዎ ተቀብለናል!' });
  } catch (error) {
    res.status(500).json({ error: 'የሰርቨር ስህተት' });
  }
});

app.get('/api/transactions', async (req, res) => {
  res.json(await Transaction.find().sort({ createdAt: -1 }));
});

app.post('/api/transactions/:id/approve', async (req, res) => {
  if (req.headers.authorization !== `Bearer ${process.env.ADMIN_PASSWORD}`)
    return res.status(403).json({ error: 'ያልተፈቀደ' });
  const txn = await Transaction.findById(req.params.id);
  if (!txn || txn.status !== 'Pending') return res.status(400).json({ error: 'አይቻልም' });
  const raffle = await Raffle.findById(txn.raffleId);
  const generatedTickets = [];
  const existing = await Transaction.find({ raffleId: txn.raffleId, status: 'Approved' });
  const used = new Set(existing.flatMap(t => t.ticketNumbers));
  for (let i = 0; i < txn.qty; i++) {
    let code;
    do { code = `ET-${crypto.randomInt(1000, 9999)}`; } while (used.has(code));
    used.add(code); generatedTickets.push(code);
  }
  txn.status = 'Approved'; txn.ticketNumbers = generatedTickets;
  raffle.soldTickets += txn.qty;
  await txn.save(); await raffle.save();
  res.json({ success: true, tickets: generatedTickets });
});

app.post('/api/raffles/:id/draw', async (req, res) => {
  if (req.headers.authorization !== `Bearer ${process.env.ADMIN_PASSWORD}`)
    return res.status(403).json({ error: 'ያልተፈቀደ' });
  const raffle = await Raffle.findById(req.params.id);
  if (raffle.status === 'completed') return res.status(400).json({ error: 'ቀድሞ ወጥቷል' });
  const approved = await Transaction.find({ raffleId: raffle._id, status: 'Approved' });
  const pool = [];
  approved.forEach(t => t.ticketNumbers.forEach(num => pool.push({ ticketNumber: num, name: t.buyerName, phone: t.phone })));
  if (pool.length === 0) return res.status(400).json({ error: 'የተጣራ ትኬት የለም' });
  const winner = pool[crypto.randomInt(0, pool.length)];
  raffle.status = 'completed'; raffle.winner = winner;
  await raffle.save();
  res.json({ success: true, winner });
});

app.get('/api/init', async (req, res) => {
  const count = await Raffle.countDocuments();
  if (count === 0) {
    await Raffle.create([
      { title: 'iPhone 16 Pro Max', description: 'አዲስ', image: 'https://images.unsplash.com/photo-1695048133142-1a20484d2569?w=800', price: 200, totalTickets: 50 },
      { title: '100,000 ብር', description: 'ጥሬ ገንዘብ', image: 'https://images.unsplash.com/photo-1580519542036-c47de6196ba5?w=800', price: 100, totalTickets: 200 }
    ]);
  }
  res.json({ message: 'Initialized' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
