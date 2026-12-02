import { projects } from "./app-course.mjs";

export function appPage(render, renderWorkspace, stamp) {
  const url = "https://ol1x.xyz/mycel/learn/apps/";
  const title = "Build an app with Mycel";
  const description = "Build a working to-do list and a word guessing game in seven beginner lessons that run in your browser.";
  const data = JSON.stringify(projects).replaceAll("<", "\\u003c");
  return stamp(`<!doctype html>
<html lang="en" data-worker="/mycel/play/worker.js?v=1">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#1a1a1b">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${url}">
<link rel="icon" href="/mycel/brand/mycel-32.png" type="image/png">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="https://ol1x.xyz/mycel/brand/mycel-512.png">
<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "LearningResource", name: title, description, url, inLanguage: "en" })}</script>
<link rel="stylesheet" href="/mycel/site.css">
<link rel="stylesheet" href="/mycel/learn/learn.css">
<link rel="stylesheet" href="/mycel/learn/ide.css">
<style>body{overflow-x:hidden}</style>
</head>
<body>
<nav class="mycel-nav" aria-label="Mycel"><div class="mycel-nav-inner"><a class="mycel-brand" href="/mycel/"><img src="/mycel/brand/mycel-128.png" alt=""><span>mycel</span></a><div class="mycel-links"><a href="/mycel/learn/">learn</a><a href="/mycel/docs/">docs</a><a href="/mycel/play/">play</a><a href="/mycel/learn/#guides">guides</a><a class="mycel-download" href="/mycel/download/">download</a></div></div></nav>
<main class="wrap">
<h1>${title}</h1>
<p class="intro">Start with one line that shows a task. In seven short lessons, turn it into a to-do list you can use, then make a word guessing game. In a lesson, choose <strong>Use example</strong> to fill the editor and press <strong>Run</strong>.</p>
<div id="tour">
${render(projects.lessons, projects.levels, projects.course)}
${renderWorkspace()}
</div>
</main>
<footer><a href="/mycel/learn/">Learn Mycel</a> &middot; <a href="/mycel/">Mycel</a></footer>
<script type="application/json" id="app-course">${data}</script>
<script src="/mycel/learn/progress.js"></script>
<script src="/mycel/learn/ide.js"></script>
<script src="/mycel/learn/lessons.js"></script>
<script src="/mycel/learn/tour.js"></script>
</body>
</html>
`);
}
