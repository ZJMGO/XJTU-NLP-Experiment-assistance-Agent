"""Keep visual-page resources and shared version navigation reachable over HTTP."""
import re
import json
import tempfile
import threading
import unittest
from html.parser import HTMLParser
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from lab import server as app
from lab.auth import AuthStore


class LocalResources(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = set()
        self.experiment_targets = []

    def handle_starttag(self, tag, attributes):
        attributes = dict(attributes)
        if tag == "a" and "experiment-entry" in attributes.get("class", "").split():
            self.experiment_targets.append(attributes.get("href"))
        source = attributes.get("src") if tag in {"script", "img"} else None
        if tag == "link" and "stylesheet" in attributes.get("rel", "").split():
            source = attributes.get("href")
        if source and source.startswith("/") and not source.startswith("//"):
            self.paths.add(source)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        return None


class QuietHandler(app.Handler):
    def log_message(self, format, *args):
        pass


class VisualNavigationRouteTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temporary = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temporary.cleanup)
        root = Path(temporary.name)
        auth = AuthStore(root / "auth.sqlite3", max_users=1, invite_code="visual-test")
        auth.register("visual_review", "test-password-123", "visual-test")
        _, cls.token = auth.login("visual_review", "test-password-123")
        patcher = patch.object(app, "AUTH", auth)
        patcher.start()
        cls.addClassCleanup(patcher.stop)
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.addClassCleanup(cls.stop_server)
        cls.base = f"http://127.0.0.1:{cls.server.server_port}"
        cls.opener = build_opener(NoRedirect())

    @classmethod
    def stop_server(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=10)

    def request(self, path, *, authenticated=True, status=200):
        headers = {"Cookie": f"nlp_session={self.token}"} if authenticated else {}
        request = Request(self.base + path, headers=headers)
        try:
            response = self.opener.open(request, timeout=10)
        except HTTPError as error:
            response = error
        with response:
            body = response.read()
            self.assertEqual(response.status, status, f"{path}: {body[:160]!r}")
            return body

    def test_every_html_stylesheet_script_and_image_is_served(self):
        """A file on disk must also be exposed by the server's static allowlist."""
        resources = {}
        for page in (app.ROOT / "web").glob("*.html"):
            parser = LocalResources()
            parser.feed(page.read_text(encoding="utf-8"))
            for resource in parser.paths:
                resources.setdefault(resource, []).append(page.name)
        self.assertIn("/experiment-visual-refresh.css?v=1", resources)
        self.assertIn("/brand-config.js?v=1", resources)
        self.assertIn("/assets/nlp-model-map.webp", resources)
        self.assertIn("/assets/course-experiment-flow.webp", resources)
        for resource, pages in sorted(resources.items()):
            with self.subTest(resource=resource, pages=pages):
                self.assertGreater(len(self.request(resource, authenticated=False)), 0)

    def test_health_identifies_the_service_without_login_or_private_paths(self):
        health = json.loads(self.request('/api/health', authenticated=False))
        self.assertEqual(health['service'], 'nlp-whylab')
        self.assertEqual(health['status'], 'ok')
        self.assertEqual(health['port'], self.server.server_port)
        self.assertRegex(health['instance'], r'^[0-9a-f]{16}$')
        self.assertNotIn(str(app.ROOT), json.dumps(health))

    def test_brand_and_webp_assets_use_expected_content_types(self):
        expected = {
            "/brand-config.js": "text/javascript",
            "/assets/nlp-model-map.webp": "image/webp",
            "/assets/course-experiment-flow.webp": "image/webp",
        }
        for path, content_type in expected.items():
            with self.subTest(path=path):
                request = Request(self.base + path)
                with self.opener.open(request, timeout=10) as response:
                    self.assertEqual(response.status, 200)
                    self.assertTrue(response.headers.get("Content-Type", "").startswith(content_type))
                    self.assertGreater(len(response.read()), 0)

    def redirect_location(self, path, *, authenticated=False):
        headers = {"Cookie": f"nlp_session={self.token}"} if authenticated else {}
        request = Request(self.base + path, headers=headers)
        with self.assertRaises(HTTPError) as context:
            self.opener.open(request, timeout=10)
        with context.exception as response:
            self.assertEqual(response.code, 302)
            return response.headers["Location"]

    def test_each_model_lab_has_a_canonical_page_and_its_old_bookmark_still_works(self):
        # Check that the server and the browser's calculation files accept exactly the same IDs.
        registered = set()
        for module in (app.ROOT / "web").glob("review-*.js"):
            source = module.read_text(encoding="utf-8")
            registered.update(re.findall(r"\bregister\(\s*\{\s*id:\s*'([\w-]+)'", source))
        self.assertEqual(registered, app.MODEL_LABS)
        for topic in registered:
            canonical = "/model-lab.html?topic=" + topic
            with self.subTest(topic=topic):
                self.assertEqual(self.redirect_location("/review.html?topic=" + topic), canonical)
                login = self.redirect_location(canonical)
                self.assertEqual(parse_qs(urlsplit(login).query), {"next": [canonical]})
                self.assertEqual(self.redirect_location(login, authenticated=True), canonical)
                self.assertEqual(self.redirect_location("/login.html?review=" + topic,
                                                        authenticated=True), canonical)
                self.assertIn(b'id="review-controls"', self.request(canonical))
        for path in ("/review.html", "/review.html?topic=missing", "/model-lab.html", "/model-lab.html?topic="):
            self.assertEqual(self.redirect_location(path), "/models.html")
        self.assertEqual(self.redirect_location("/login.html?review=", authenticated=True), "/models.html")

    def test_login_resumes_local_pages_and_rejects_invalid_return_destinations(self):
        nested = "/hmm.html?" + urlencode({"return": "/applied-experiment.html?model=hmm#/inlab"})
        for destination in ("/", "/portfolio.html", "/models.html", nested, "/workbench.html?model=lstm"):
            with self.subTest(destination=destination):
                login = self.redirect_location(destination)
                self.assertEqual(urlsplit(login).path, "/login.html")
                self.assertEqual(parse_qs(urlsplit(login).query), {"next": [destination]})
                self.assertEqual(self.redirect_location(login, authenticated=True), destination)
        with_fragment = "/applied-experiment.html?model=pcfg#/report"
        self.assertEqual(self.redirect_location("/login.html?" + urlencode({"next": with_fragment}),
                                                authenticated=True), with_fragment)
        for target in ("https://other.invalid/", "//other.invalid/", "/login.html",
                       "/api/auth/me", "/source/gru_train.py", "/missing.html", "/models.html\r\n"):
            with self.subTest(target=target):
                self.assertEqual(self.redirect_location("/login.html?" + urlencode({"next": target}),
                                                        authenticated=True), "/experiments.html")
        self.assertEqual(self.redirect_location("/login.html", authenticated=True), "/experiments.html")
        self.assertEqual(self.redirect_location("/admin.html", authenticated=True), "/experiments.html")

    def test_legacy_guides_and_invalid_model_requests_have_working_destinations(self):
        cases = {
            "/workbench.html?model=ngram": "/experiment.html",
            "/workbench.html?model=rnn&return=%2Fexperiments.html": "/rnn.html?return=%2Fexperiments.html",
            "/workbench.html?model=hmm": "/applied-experiment.html?model=hmm",
            "/workbench.html?model=missing": "/models.html",
            "/ngram-guide.html": "/experiment.html",
            "/applied-experiment.html": "/experiments.html",
            "/applied-experiment.html?model=missing": "/experiments.html",
        }
        for old, destination in cases.items():
            with self.subTest(old=old):
                self.assertEqual(self.redirect_location(old), destination)
                self.assertEqual(self.redirect_location(old, authenticated=True), destination)
                self.assertIn(b"<main", self.request(destination))

    def test_shared_model_and_version_navigation_targets_are_served(self):
        targets = {"/", "/index.html", "/workbench.html", "/rnn-explainer.html",
                   "/experiment.html"} | app.MODEL_PAGES
        for filename in ("model-navigation.js", "model-registry.js"):
            source = (app.ROOT / "web" / filename).read_text(encoding="utf-8")
            targets.update(re.findall(
                r"(?:href|[\w]*[pP]age)\s*:\s*['\"](/[^'\"]*)['\"](?=\s*[,}])", source))
        for target in sorted(targets):
            with self.subTest(target=target):
                self.request(target, authenticated=False, status=302)
                page = self.request(target).decode("utf-8")
                if target != "/portfolio.html":
                    self.assertIn("/model-navigation.js", page)
                self.assertIn("/visual-shell.css", page)

    def test_historical_transformer_pages_redirect_to_current_explanation(self):
        for target in ("/graph.html", "/lab.html"):
            with self.subTest(target=target):
                request = Request(self.base + target,
                                  headers={"Cookie": f"nlp_session={self.token}"})
                with self.assertRaises(HTTPError) as context:
                    self.opener.open(request, timeout=10)
                self.assertEqual(context.exception.code, 302)
                self.assertEqual(context.exception.headers.get("Location"), "/")

    def test_every_classroom_template_loads_the_shared_mentor(self):
        for page in app.SITE_PAGES:
            template = (app.ROOT / "web" / (page.lstrip("/") or "index.html")).read_text(encoding="utf-8")
            with self.subTest(page=page):
                for asset in ("page-mentor.css", "mentor-context.js", "page-mentor.js"):
                    self.assertEqual(template.count("/" + asset + "?v="), 1)
                self.assertLess(template.index("/mentor-context.js"), template.index("/page-mentor.js"))
                if page == "/admin.html":
                    self.assertEqual(template.count("data-open-page-mentor"), 1)
                else:
                    self.assertIn("/model-navigation.js", template)

    def test_course_catalog_links_every_guided_experiment(self):
        page = self.request("/experiments.html").decode("utf-8")
        parser = LocalResources()
        parser.feed(page)
        expected = ["/experiment.html#/guide", "/bpe-experiment.html#/guide",
                    "/word2vec-experiment.html#/guide", "/recurrent-experiment.html#/guide",
                    "/transformer-experiment.html#/guide", "/bert-experiment.html#/guide",
                    *[f"/applied-experiment.html?model={model}#/guide"
                      for model in ("hmm", "text-classifier", "decoder", "pcfg")]]
        self.assertEqual(parser.experiment_targets, expected)
        self.assertNotIn("指导书设计中", page)
        for target in sorted(expected):
            with self.subTest(target=target):
                self.assertGreater(len(self.request(target)), 0)


if __name__ == "__main__":
    unittest.main()
