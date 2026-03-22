// server.js
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// نقطة صحية (Health Check) - ضروري لـ Render
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    rooms: Object.keys(rooms).length 
  });
});

app.get('/', (req, res) => {
  res.json({ 
    message: 'Test System WebSocket Server',
    status: 'running',
    documentation: '/health for status'
  });
});

const server = http.createServer(app);

// تهيئة Socket.IO - هذا هو الجزء الأهم!
const io = new Server(server, {
  cors: {
    origin: "*",  // في الإنتاج، استبدل بعنوان تطبيق Flutter الخاص بك
    methods: ["GET", "POST"],
    credentials: true
  },
  // إعدادات إضافية لتحسين الاستقرار على Render
  transports: ['websocket', 'polling'],
  allowEIO3: true,
});

// تخزين الغرف (الجلسات)
const rooms = {};

io.on('connection', (socket) => {
  console.log(`✅ Client connected: ${socket.id}`);

  // المعلم ينشئ جلسة
  socket.on('teacher:createSession', (data) => {
    const sessionId = socket.id;
    rooms[sessionId] = {
      teacherId: socket.id,
      teacherName: data.teacherName,
      students: [],
      createdAt: Date.now()
    };
    socket.join(sessionId);
    socket.emit('sessionCreated', { sessionId });
    console.log(`📡 Session created: ${sessionId} by ${data.teacherName}`);
  });

  // الطالب ينضم لجلسة
  socket.on('student:joinSession', (data) => {
    const { sessionId, studentData } = data;
    const room = rooms[sessionId];
    
    if (room) {
      socket.join(sessionId);
      room.students.push({
        socketId: socket.id,
        ...studentData
      });
      // إعلام المعلم
      io.to(sessionId).emit('student:joined', studentData);
      // إعلام الطالب بالنجاح
      socket.emit('joinedSuccess', { sessionId });
      console.log(`👤 Student ${studentData.studentName} joined session ${sessionId}`);
    } else {
      socket.emit('error', { message: 'Session not found' });
    }
  });

  // المعلم يرسل اختباراً
  socket.on('teacher:sendTest', (data) => {
    const { sessionId, testData, targetStudentIds } = data;
    const room = rooms[sessionId];
    if (!room) return;

    if (targetStudentIds && targetStudentIds.length > 0) {
      room.students.forEach(student => {
        if (targetStudentIds.includes(student.id)) {
          io.to(student.socketId).emit('newTest', testData);
        }
      });
    } else {
      io.to(sessionId).emit('newTest', testData);
    }
    console.log(`📤 Test "${testData.title}" sent to session ${sessionId}`);
  });

  // الطالب يسلم نتيجة
  socket.on('student:submitResult', (data) => {
    const { sessionId, resultData } = data;
    io.to(sessionId).emit('newResult', resultData);
    console.log(`📊 Result received from ${resultData.studentName}`);
  });

  // معلم يطلب قائمة الطلاب
  socket.on('teacher:getStudents', (sessionId) => {
    const room = rooms[sessionId];
    if (room) {
      socket.emit('studentsList', room.students);
    }
  });

  // عند قطع الاتصال
  socket.on('disconnect', () => {
    // إزالة المعلم أو الطالب من الغرف
    for (const [sessionId, room] of Object.entries(rooms)) {
      if (room.teacherId === socket.id) {
        delete rooms[sessionId];
        console.log(`🗑️ Session ${sessionId} closed (teacher disconnected)`);
        break;
      }
      const studentIndex = room.students.findIndex(s => s.socketId === socket.id);
      if (studentIndex !== -1) {
        room.students.splice(studentIndex, 1);
        console.log(`👋 Student disconnected from session ${sessionId}`);
        break;
      }
    }
  });
});

// استخدام PORT من Render أو 8080 كقيمة افتراضية
const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📡 WebSocket endpoint: ws://localhost:${PORT} or wss://your-app.onrender.com`);
});