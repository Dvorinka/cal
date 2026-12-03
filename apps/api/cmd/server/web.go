package main

import (
	"io/fs"
	"net/http"
	"os"
	"path"
	"strings"
)

// withWeb serves the built web app from dir for every non-/api path, falling
// back to index.html so client-side routes work.
func withWeb(api http.Handler, dir string) http.Handler {
	web := os.DirFS(dir)
	files := http.FileServerFS(web)
	mux := http.NewServeMux()
	mux.Handle("/api/", api)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if st, err := fs.Stat(web, name); err != nil || st.IsDir() {
			r.URL.Path = "/"
		}
		securityHeaders(w, r.URL.Path)
		files.ServeHTTP(w, r)
	})
	return mux
}

// securityHeaders applies to the web app only; the API sets its own. The
// service workers must never be served stale.
func securityHeaders(w http.ResponseWriter, urlPath string) {
	h := w.Header()
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("X-Frame-Options", "SAMEORIGIN")
	h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
	h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
	h.Set("Content-Security-Policy",
		"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "+
			"img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; "+
			"frame-ancestors 'self'; base-uri 'self'; form-action 'self'")
	if urlPath == "/sw.js" || urlPath == "/sw-push.js" {
		h.Set("Cache-Control", "no-cache")
	}
}
