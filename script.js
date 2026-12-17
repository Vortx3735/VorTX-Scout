async function loadData() {
  const res = await fetch('/api/getData');
  const data = await res.json();

  console.log(data);

  document.getElementById("output").innerText = JSON.stringify(data);
}

loadData();
