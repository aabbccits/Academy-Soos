# 1. Base image (Node.js استعمال کریں گے)
FROM node:20-alpine

# 2. ورکنگ ڈائریکٹری سیٹ کریں
WORKDIR /app

# 3. پیکج فائلیں کاپی کریں
COPY package*.json ./

# 4. ضروری پیکجز انسٹال کریں
RUN npm install

# 5. باقی سارا کوڈ کاپی کریں
COPY . .

# 6. فرنٹ اینڈ (Vite) کو بلڈ کریں
RUN npm run build

# 7. سرور کا پورٹ بتائیں
EXPOSE 3000
ENV PORT=3000

# 8. سرور کو سٹارٹ کریں (یہ آپ کی package.json والی کمانڈ چلائے گا)
CMD ["npm", "run", "start"]
