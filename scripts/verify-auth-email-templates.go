// Run from the repository root: go run scripts/verify-auth-email-templates.go
// Uses the same Go html/template engine as Supabase Auth, without network I/O.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"html"
	"html/template"
	"net/url"
	"os"
	"regexp"
	"strings"
)

type entry struct {
	ID        string   `json:"id"`
	Kind      string   `json:"kind"`
	File      string   `json:"file"`
	Variables []string `json:"variables"`
}

func require(ok bool, id, message string) {
	if !ok {
		fmt.Fprintf(os.Stderr, "FAIL %s: %s\n", id, message)
		os.Exit(1)
	}
}

func main() {
	raw, err := os.ReadFile("supabase/templates/manifest.json")
	if err != nil {
		panic(err)
	}
	var manifest struct {
		Templates []entry `json:"templates"`
	}
	if err := json.Unmarshal(raw, &manifest); err != nil {
		panic(err)
	}
	require(len(manifest.Templates) == 13, "catalog", "expected 13 templates")
	linkPattern := regexp.MustCompile(`data-email-action="(primary|fallback)" href="([^"]+)"`)
	sample := map[string]any{
		"SiteURL":   "https://www.faddebo.se",
		"TokenHash": strings.Repeat("a1", 28),
		"Token":     "10987654",
		"NewEmail":  `new+<script>alert("new")</script>@example.invalid`,
		"OldEmail":  `old+<script>alert("old")</script>@example.invalid`,
		"Email":     `user+<script>alert("email")</script>@example.invalid`,
		"Phone":     `+460123<svg/onload=alert(1)>`,
		"OldPhone":  `+460456<svg/onload=alert(2)>`,
		"Provider":  `<script>alert("provider")</script>`,
		"FactorType": `<img src=x onerror=alert(1)>`,
	}
	expected := map[string][2]string{
		"confirmation": {"signup", "/mina-sidor"},
		"invite":       {"invite", "/aterstall-losenord"},
		"recovery":     {"recovery", "/aterstall-losenord"},
		"magic_link":   {"magiclink", "/mina-sidor"},
		"email_change": {"email_change", "/mina-sidor/profil"},
	}
	for _, item := range manifest.Templates {
		source, err := os.ReadFile(item.File)
		if err != nil {
			panic(err)
		}
		parsed, err := template.New(item.ID).Option("missingkey=error").Parse(string(source))
		if err != nil {
			panic(err)
		}
		data := map[string]any{}
		for _, variable := range item.Variables {
			data[variable] = sample[variable]
		}
		var rendered bytes.Buffer
		if err := parsed.Execute(&rendered, data); err != nil {
			panic(err)
		}
		body := rendered.String()
		for _, forbidden := range []string{"<script", "<svg", "<img src=x", "#ZgotmplZ", "<no value>", "{{", "}}"} {
			require(!strings.Contains(body, forbidden), item.ID, "unescaped data or unrendered template: "+forbidden)
		}
		links := linkPattern.FindAllStringSubmatch(body, -1)
		if item.ID == "reauthentication" {
			require(len(links) == 0, item.ID, "reauthentication must show its code instead of a sign-in link")
			require(strings.Contains(body, ">10987654</p>"), item.ID, "reauthentication code was not rendered")
		} else {
			count := 1
			if item.Kind == "authentication" {
				count = 2
			}
			require(len(links) == count, item.ID, "missing primary or fallback link")
			for _, link := range links {
				decoded := html.UnescapeString(link[2])
				parsedURL, err := url.Parse(decoded)
				require(err == nil && parsedURL.Scheme == "https" && parsedURL.Host == "www.faddebo.se", item.ID, "action left the configured application origin")
				if target, ok := expected[item.ID]; ok {
					require(parsedURL.Path == "/auth/confirm", item.ID, "missing SSR confirmation route")
					require(parsedURL.Query().Get("token_hash") == sample["TokenHash"], item.ID, "token hash changed during rendering")
					require(parsedURL.Query().Get("type") == target[0], item.ID, "wrong Supabase OTP type")
					require(parsedURL.Query().Get("next") == target[1], item.ID, "wrong next page")
				}
			}
			if count == 2 {
				require(links[0][2] == links[1][2], item.ID, "button and fallback links differ")
			}
		}
		fmt.Printf("PASS %s: Go rendering, escaping and action links\n", item.ID)
	}
}
