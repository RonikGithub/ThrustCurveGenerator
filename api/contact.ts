import { handleContact } from '../server/contact.js';

// Vercel Function (Node.js runtime, Web handler signature).
export function POST(request: Request): Promise<Response> {
  return handleContact(request, process.env);
}

export function GET(request: Request): Promise<Response> {
  return handleContact(request, process.env);
}
