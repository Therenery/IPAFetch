FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html styles.css app.js robots.txt sitemap.xml logo.svg icon-512.png site.config.json /usr/share/nginx/html/
COPY downloads /usr/share/nginx/html/downloads
COPY assets /usr/share/nginx/html/assets
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
