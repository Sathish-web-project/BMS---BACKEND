import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { aiController } from '../controllers/ai.controller';
import { authenticateJWT } from '../middleware/auth.middleware';
import { authorizePermission } from '../middleware/rbac.middleware';

const router = Router();

const uploadDir = path.join(process.cwd(), 'public', 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, `ai-${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname)}`)
});

const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });

router.use(authenticateJWT);

router.post('/chat', authorizePermission('AI Assistant', 'view'), aiController.chat);
router.post('/execute-action', authorizePermission('AI Assistant', 'manage'), aiController.executeAction);
router.post('/analyze-document', authorizePermission('AI Assistant', 'create'), upload.single('file'), aiController.analyzeDocument);
router.post('/recommend-manager', authorizePermission('AI Assistant', 'view'), aiController.recommendManager);

router.get('/conversations', authorizePermission('AI Assistant', 'view'), aiController.getConversations);
router.post('/conversations', authorizePermission('AI Assistant', 'create'), aiController.createConversation);
router.put('/conversations/:id', authorizePermission('AI Assistant', 'create'), aiController.updateConversation);
router.delete('/conversations/:id', authorizePermission('AI Assistant', 'manage'), aiController.deleteConversation);
router.delete('/conversations/:id/messages', authorizePermission('AI Assistant', 'manage'), aiController.clearConversationMessages);

router.get('/chats', authorizePermission('AI Assistant', 'view'), aiController.getChats);
router.post('/chats', authorizePermission('AI Assistant', 'create'), aiController.saveMessage);
router.put('/chats/:id', authorizePermission('AI Assistant', 'view'), aiController.updateMessage);

export default router;
