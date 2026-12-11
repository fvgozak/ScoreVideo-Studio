#!/usr/bin/env python3
"""Encode a short real H.264 MP4 through the worker and OPFS in Chromium."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        if self.path == '/worker-smoke':
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.end_headers()
            self.wfile.write(b'<!doctype html><title>Worker MP4 smoke</title>')
        else:
            super().do_GET()

    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=['--no-sandbox'])
        try:
            page = browser.new_page()
            page.goto(f'http://127.0.0.1:{server.server_port}/worker-smoke')
            result = page.evaluate('''async () => {
              const {WorkerMp4Bridge} = await import('/static/offline/mp4-worker-client.js');
              const canvas = document.createElement('canvas');canvas.width=64;canvas.height=64;
              const ctx=canvas.getContext('2d');
              const config={codec:'avc1.42001f',width:64,height:64,framerate:30,bitrate:500000,
                bitrateMode:'variable',latencyMode:'quality',hardwareAcceleration:'no-preference',avc:{format:'avc'}};
              const support=await VideoEncoder.isConfigSupported(config);
              if(!support.supported)throw Error('Chromium H.264 test config unavailable');
              const name='scoremotion-worker-smoke-'+crypto.randomUUID()+'.part';
              const directory=await navigator.storage.getDirectory();
              let bridge;
              try{
                ctx.fillStyle='#142438';ctx.fillRect(0,0,64,64);
                const started=await WorkerMp4Bridge.start({canvas,fps:30,encoderConfig:config,opfsName:name,
                  hasAudio:true,initTimeoutMs:15000,diagnostics:{videoSample(){},videoPacket(){},canvasSubmit(){},fail(){}}});
                if(!started.ok)throw Error('Worker start: '+started.code+' '+started.error);
                bridge=started.bridge;
                for(let i=0;i<30;i++){
                  ctx.fillStyle=`rgb(${i*7%255}, ${i*13%255}, 100)`;ctx.fillRect(0,0,64,64);
                  bridge.submitFrame(canvas,i,i/30,1/30);
                }
                const audio=new AudioBuffer({length:48000,numberOfChannels:2,sampleRate:48000});
                for(let ch=0;ch<2;ch++){const data=audio.getChannelData(ch);for(let i=0;i<data.length;i++)data[i]=.05*Math.sin(2*Math.PI*440*i/48000);}
                await bridge.streamAudioBuffer(audio,1,()=>false);
                const finished=await bridge.finalize({timeoutMs:30000});
                const file=await (await directory.getFileHandle(name)).getFile();
                const head=new TextDecoder().decode((await file.slice(4,8).arrayBuffer()));
                if(head!=='ftyp'||file.size<200||finished.encodedPackets!==30||finished.audioEncodedPackets<1)
                  throw Error('Invalid MP4 result '+JSON.stringify({head,size:file.size,finished}));
                return {mode:started.mode,frames:finished.encodedPackets,audioPackets:finished.audioEncodedPackets,bytes:file.size,opfsWrites:finished.opfsStats.opfsWriteCount};
              }finally{try{bridge?.terminate();}catch(_){}try{await directory.removeEntry(name);}catch(_){}}
            }''')
            assert result['frames'] == 30 and result['audioPackets'] > 0 and result['bytes'] > 200 and result['opfsWrites'] > 0, result
            cleanup = page.evaluate('''async () => {
              const {WorkerMp4Bridge}=await import('/static/offline/mp4-worker-client.js');
              const directory=await navigator.storage.getDirectory();
              const name='scoremotion-worker-bad-'+crypto.randomUUID()+'.part';
              try{
                const result=await WorkerMp4Bridge.start({fps:30,opfsName:name,hasAudio:false,initTimeoutMs:15000,
                  encoderConfig:{codec:'invalid-codec',width:64,height:64,framerate:30,bitrate:500000}});
                if(result.ok)throw Error('Invalid codec was accepted');
                try{await directory.getFileHandle(name);return false;}
                catch(e){if(e.name==='NotFoundError')return true;throw e;}
              }finally{try{await directory.removeEntry(name);}catch(_){}}
            }''')
            assert cleanup, 'Failed worker startup left an OPFS file'
            print(f"PASS: real Chromium {result['mode']} worker, 30 H.264 frames, AAC audio, OPFS MP4 ({result['bytes']} bytes), failed-start cleanup")
        finally:
            browser.close()
finally:
    server.shutdown()
