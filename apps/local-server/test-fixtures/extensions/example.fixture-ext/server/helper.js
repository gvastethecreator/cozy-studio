// A dummy helper process, standing in for a model engine. It only stays alive, so tests can prove
// that stopping or killing Studio also ends every process an extension started.
setInterval(() => {}, 60_000);
