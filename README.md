# حرب الاحترام — النشر على Coolify

لعبة كروت عربية في ملف واحد (`index.html`) بدون أي بناء أو قاعدة بيانات. يكفي أن تخدمها Nginx.

## محتويات المجلد

| الملف | الوظيفة |
| --- | --- |
| `index.html` | اللعبة كاملة (الصور والأصوات مدمجة داخلها) |
| `Dockerfile` | صورة Nginx خفيفة تخدم اللعبة على المنفذ 80 |
| `nginx.conf` | ضغط gzip، رؤوس أمان، ومسار فحص الصحة `/healthz` |
| `docker-compose.yml` | للنشر بطريقة Docker Compose في Coolify (بدون حجز منافذ) |

## الخطوة 1: ارفع المجلد إلى GitHub

```bash
cd respect-war-coolify
git init
git add .
git commit -m "حرب الاحترام"
git branch -M main
git remote add origin https://github.com/USERNAME/respect-war.git
git push -u origin main
```

(أنشئ المستودع `respect-war` على GitHub أولاً، واستبدل `USERNAME` باسم حسابك.)

## الخطوة 2: أنشئ التطبيق في Coolify

### الطريقة أ — Static (الأسهل)

1. افتح مشروعك في Coolify ← **+ New** ← **Public Repository** (أو GitHub App إذا كان المستودع خاصاً).
2. الصق رابط المستودع ← **Check Repository**، والفرع `main`.
3. **Build Pack**: اختر **Static**.
4. **Base Directory**: `/`
5. **Domains**: اكتب نطاقك، مثلاً `https://game.example.com`
6. اضغط **Deploy**.

### الطريقة ب — Dockerfile (تحكم كامل)

1. نفس الخطوتين 1 و 2 أعلاه.
2. **Build Pack**: اختر **Dockerfile**، و **Dockerfile Location**: `/Dockerfile`
3. **Ports Exposes**: `80`
4. **Domains**: نطاقك ← **Deploy**.
5. (اختياري) **Health Check** ← المسار `/healthz` والمنفذ `80`.

## الخطوة 3: النطاق والـ HTTPS

- أضف سجل DNS من نوع **A** يشير من نطاقك (مثل `game.example.com`) إلى عنوان IP لخادم Coolify.
- اكتب النطاق بـ `https://` في حقل Domains، وسيصدر Coolify شهادة SSL تلقائياً.
- بدون نطاق: اترك الحقل فارغاً، وسيعطيك Coolify رابطاً مؤقتاً.

## التحديث التلقائي

مع **GitHub App** في Coolify، كل `git push` يعيد النشر تلقائياً. مع **Public Repository** اضغط **Redeploy** بعد كل تحديث، أو فعّل Webhook من إعدادات التطبيق.

## تجربة محلية قبل النشر

```bash
docker build -t respect-war .
docker run --rm -p 8081:80 respect-war
```

ثم افتح `http://localhost:8081`

> ملاحظة: ملف `docker-compose.yml` لا يحجز أي منفذ على الخادم عمداً، لأن بروكسي Coolify هو من يوجّه النطاق إلى الحاوية على المنفذ 80. حجز منفذ مثل 8080 يسبب خطأ «port is already allocated».

## ملاحظات

- اللعبة تحمّل خط Cairo من Google Fonts؛ إن لم يتوفر الإنترنت تستخدم خطاً بديلاً.
- الإعدادات وأسماء اللاعبين تُحفظ في متصفح كل لاعب (localStorage)، ولا يُخزَّن شيء على الخادم.
- اللعب الجماعي يتم على نفس الجهاز بالتناوب.
