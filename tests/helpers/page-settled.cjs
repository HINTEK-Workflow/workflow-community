// A page that has just appeared finishes its first drawing (React's effects, such as a new job's "Ny" starting from a blank
// task) in the frame after. A person never types in that frame; a test that fills a field the moment its heading shows can,
// under a loaded full run, and then its text is replaced by the blank task. Wait for two frames and a turn first.
async function pageSettled(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0)))));
}

module.exports = { pageSettled };
