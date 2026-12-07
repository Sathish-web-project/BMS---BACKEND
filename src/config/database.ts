import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { logger } from '../utils/logger';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://mock-project.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'mock-service-role-key';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

export const connectDB = async () => {
  // Supabase connects over HTTP/REST on query execution, so no persistent connection is required.
  logger.info('Supabase client initialized.');
};
