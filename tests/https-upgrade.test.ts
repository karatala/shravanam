import { expect, test } from "bun:test";
import { httpFallback, httpsUpgrade } from "../src/sites/https";
import { mediaRedirect, siteRedirect } from "../src/sites/fetch-policy";
import { sourceAddress, sourceNavigation, sourceNewWindow } from "../src/sources";

test("plain http addresses become the same https address", () => {
  expect(httpsUpgrade("http://audioveda.ru/audios/1762?a=1")).toBe("https://audioveda.ru/audios/1762?a=1");
  expect(httpsUpgrade("HTTP://audioveda.ru")).toBe("https://audioveda.ru");
  expect(httpsUpgrade("http://audioveda.ru:80/x")).toBe("https://audioveda.ru/x");
  expect(httpsUpgrade("http://audioveda.ru:8080/x")).toBe("http://audioveda.ru:8080/x");
  expect(httpsUpgrade("https://audioveda.ru/")).toBe("https://audioveda.ru/");
  expect(httpsUpgrade("javascript:alert(1)")).toBe("javascript:alert(1)");
});

test("the source browser opens http pages and redirects over https", () => {
  expect(sourceNavigation("http://audioveda.ru/")).toEqual({ url: "https://audioveda.ru/", upgraded: true });
  expect(sourceNavigation("https://audioveda.ru/users/sign_in")).toEqual({ url: "https://audioveda.ru/users/sign_in", upgraded: false });
  expect(sourceNavigation("http://audioveda.ru:8080/")).toBeNull();
  expect(sourceNavigation("http://user:pw@audioveda.ru/")).toBeNull();
  expect(sourceNavigation("intent://scan#Intent;end")).toBeNull();
  expect(sourceAddress("http://audioveda.ru/audios/1762")).toBe("https://audioveda.ru/audios/1762");
});

test("site page and media redirects to http continue over https", () => {
  expect(siteRedirect("https://audioveda.ru/users/sign_in", "http://audioveda.ru/")).toBe("https://audioveda.ru/");
  expect(siteRedirect("https://audioveda.ru/audios/1762", "http://evil.example/")).toBeNull();
  expect(mediaRedirect("https://audioveda.ru/files/a.mp3", "http://cdn.example.net/a.mp3?t=1")).toBe("https://cdn.example.net/a.mp3?t=1");
  expect(mediaRedirect("https://audioveda.ru/files/a.mp3", "http://cdn.example.net:8080/a.mp3")).toBeNull();
});

test("links that ask for a new window open in the same website view", () => {
  expect(sourceNewWindow("https://audioveda.ru/tags/146")).toBe("https://audioveda.ru/tags/146");
  expect(sourceNewWindow("http://audioveda.ru/uploads/store/a.mp3")).toBe("https://audioveda.ru/uploads/store/a.mp3");
  expect(sourceNewWindow(undefined)).toBeNull();
  expect(sourceNewWindow("javascript:alert(1)")).toBeNull();
  expect(sourceNewWindow("file:///etc/passwd")).toBeNull();
});
test("the http fallback address is the same address over plain HTTP", () => {
  expect(httpFallback("https://audioveda.ru/audios/1762?a=1")).toBe("http://audioveda.ru/audios/1762?a=1");
  expect(httpFallback("HTTPS://audioveda.ru")).toBe("http://audioveda.ru");
  expect(httpFallback("https://audioveda.ru:8443/x")).toBeNull();
  expect(httpFallback("https://user@audioveda.ru/")).toBeNull();
  expect(httpFallback("http://audioveda.ru/")).toBeNull();
  expect(httpFallback("ftp://audioveda.ru/")).toBeNull();
});