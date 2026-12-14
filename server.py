import os, json, re, ssl, smtplib
from email.message import EmailMessage
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

env = os.environ
live = all(env.get(k) for k in ('SMTP_HOST','SMTP_USER','SMTP_PASSWORD','MAIL_TO'))
root = Path(__file__).resolve().parent

class Site(BaseHTTPRequestHandler):
    def reply(self, body=b'', kind='text/plain'):
        self.send_response(200)
        self.send_header('Content-Type',kind)
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split('?')[0]
        if path == '/mode':
            return self.reply(json.dumps(dict(live=live)).encode(),'application/json')
        if path == '/':
            path = '/index.html'
        if re.fullmatch('/[a-z]+[.](html|css|js)',path) and (root/path[1:]).is_file():
            mime = {'html':'text/html','css':'text/css','js':'text/javascript'}
            return self.reply((root/path[1:]).read_bytes(),mime[path.split('.')[-1]]+'; charset=utf-8')
        if re.fullmatch('/assets/[a-z0-9-]+[.](webp|png|woff2)',path) and (root/path[1:]).is_file():
            mime = {'webp':'image/webp','png':'image/png','woff2':'font/woff2'}
            return self.reply((root/path[1:]).read_bytes(),mime[path.split('.')[-1]])
        self.send_error(404)

    def do_POST(self):
        if self.path != '/lead' or not live:
            return self.send_error(404)
        try:
            size = int(self.headers.get('Content-Length','0'))
            if not 0 < size <= 12000 or self.headers.get_content_type() != 'application/json':
                raise ValueError()
            data = json.loads(self.rfile.read(size))
            name, email, body = [data[k].strip() for k in ('name','email','message')]
            if not (0<len(name)<=100 and 0<len(body)<=1500 and len(email)<=160 and re.fullmatch(r'[\w.+-]+@[\w.-]+[.]\w+',email)):
                raise ValueError()
        except (ValueError, KeyError, TypeError, AttributeError):
            return self.send_error(400)
        msg = EmailMessage()
        msg['From'],msg['To'],msg['Reply-To'] = env['SMTP_USER'],env['MAIL_TO'],email
        msg['Subject'] = 'MOKO — нова заявка'
        msg.set_content(f'{name}\n{email}\n\n{body}')
        try:
            with smtplib.SMTP_SSL(env['SMTP_HOST'],465,context=ssl.create_default_context(),timeout=12) as smtp:
                smtp.login(env['SMTP_USER'],env['SMTP_PASSWORD'])
                smtp.send_message(msg)
        except (OSError,smtplib.SMTPException):
            return self.send_error(502)
        self.reply(b'ok')

if __name__ == '__main__':
    ThreadingHTTPServer(('127.0.0.1',8765),Site).serve_forever()
