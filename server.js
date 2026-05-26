const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const app = express();
const server = http.createServer(app);

// ── CORS: اسمح لـ TivaPlay بالوصول ──
const io = new Server(server, {
    cors: {
        origin: '*',
        methods: ['GET', 'POST']
    }
});

app.use(cors());

// ── API Key للحماية ──
const API_KEY = process.env.TIVA_API_KEY || 'kiro_pop_tivaplay_secret_2026';

// ── الغرف النشطة ──
const rooms = {};

// ── Health check endpoint ──
app.get('/', (req, res) => {
    res.json({
        status: 'TivaPlay Signaling Server is running ✅',
        rooms: Object.keys(rooms).length,
        timestamp: new Date().toISOString()
    });
});

app.get('/health', (req, res) => {
    res.json({ ok: true });
});

// ── Socket.io: منطق الـ Signaling ──
io.use((socket, next) => {
    const apiKey = socket.handshake.auth?.apiKey;
    if (apiKey !== API_KEY) {
        return next(new Error('Unauthorized: Invalid API Key'));
    }
    next();
});

io.on('connection', (socket) => {
    console.log(`[+] Client connected: ${socket.id}`);

    // ── دخول غرفة ──
    socket.on('join-room', (roomId, userId) => {
        socket.join(roomId);
        socket.roomId = roomId;
        socket.userId = userId || socket.id;

        if (!rooms[roomId]) rooms[roomId] = new Set();
        rooms[roomId].add(socket.id);

        // أبلغ باقي أعضاء الغرفة إن حد جديد دخل
        socket.to(roomId).emit('user-connected', socket.id);

        console.log(`[Room ${roomId}] ${socket.id} joined | Members: ${rooms[roomId].size}`);
    });

    // ── WebRTC Signal (offer / answer / ICE) ──
    socket.on('signal', (data) => {
        const { room, signal, targetUserId } = data;

        if (!room || !signal) return;

        // لو في targetUserId محدد، ابعته بس له
        if (targetUserId) {
            // إيجاد الـ socket بتاع الـ target
            const targetSocket = [...(io.sockets.sockets.values())]
                .find(s => s.userId === targetUserId || s.id === targetUserId);

            if (targetSocket) {
                targetSocket.emit('signal', {
                    signal,
                    sender: socket.id,
                    senderUserId: socket.userId
                });
            }
        } else {
            // broadcast لكل أعضاء الغرفة ما عدا المرسل
            socket.to(room).emit('signal', {
                signal,
                sender: socket.id,
                senderUserId: socket.userId
            });
        }
    });

    // ── رسائل الشات ──
    socket.on('chat-message', (data) => {
        const { room, message } = data;
        if (!room || !message) return;
        socket.to(room).emit('chat-message', {
            sender: socket.id,
            message
        });
    });

    // ── مغادرة / قطع الاتصال ──
    socket.on('disconnect', () => {
        const roomId = socket.roomId;
        if (roomId && rooms[roomId]) {
            rooms[roomId].delete(socket.id);
            if (rooms[roomId].size === 0) delete rooms[roomId];
            socket.to(roomId).emit('user-disconnected', socket.id);
        }
        console.log(`[-] Client disconnected: ${socket.id}`);
    });
});

// ── تشغيل السيرفر ──
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`\n🚀 TivaPlay Signaling Server running on port ${PORT}`);
    console.log(`🔑 API Key: ${API_KEY}`);
    console.log(`🌍 Ready to accept connections\n`);
});
