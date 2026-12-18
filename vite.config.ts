import {defineConfig,loadEnv} from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import {api} from './server/api.mjs';
import configHandler from './api/config.mjs';
import syncHandler from './api/sync.mjs';
export default defineConfig(({mode})=>{const env=loadEnv(mode,process.cwd(),''); for(const key of ['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY'])if(env[key])process.env[key]=env[key]; const cloud=env.VITE_TERRITORY_CLOUD==='1';
const handler=(req,res,next)=>{if(cloud&&req.url?.split('?')[0]==='/api/config')return configHandler(req,res);if(cloud&&req.url?.split('?')[0]==='/api/sync')return syncHandler(req,res);if(cloud)return next();return api(req,res,next);};
return {base:'./',plugins:[react(),tailwind(),{name:'territory-api',configureServer(server){server.middlewares.use(handler);},configurePreviewServer(server){server.middlewares.use(handler);}}],server:{host:'127.0.0.1'},preview:{host:'127.0.0.1'}};});
