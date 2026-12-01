#!/usr/bin/env bash
set -euo pipefail
image=${1:?pass the prebuilt image reference}
name=play-pdf-smoke-$$
network=$name-net
fixture=$name-fixture
cleanup() {
    docker rm -f "$name" "$fixture" >/dev/null 2>&1 || true
    docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker network create --internal "$network" >/dev/null
docker run -d --name "$fixture" --network "$network" --network-alias document --entrypoint node "$image" -e \
    'require("http").createServer((req,res)=>{res.setHeader("Content-Type","text/html");res.end("<h1>Local fixture</h1>")}).listen(8000)' >/dev/null
docker run -d --cap-add NET_ADMIN --network "$network" --name "$name" -e PORT=8080 \
    -e IPV4_CIDR_BLACKLIST=192.0.2.0/24 -e IPV6_CIDR_BLACKLIST=2001:db8::/32 "$image" >/dev/null
for attempt in $(seq 1 30); do
    if docker exec "$name" node -e 'fetch("http://127.0.0.1:8080/doc.json").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'; then break; fi
    if [[ $attempt == 30 ]]; then docker logs "$name"; exit 1; fi
    sleep 1
done
# A numeric fixture address removes DNS from the direct-socket isolation check.
fixture_ip=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$fixture")
docker exec --user 12345:12345 "$name" node -e '
    const s=require("net").connect(8000, process.argv[1]);
    s.once("connect",()=>process.exit(1)).once("error",()=>process.exit(0));
    setTimeout(()=>process.exit(2), 5000);
' "$fixture_ip"
docker exec -i "$name" node <<'JS'
const assert = require("node:assert/strict");
const base = "http://127.0.0.1:8080";
async function verify(input, expected) {
    const r = await fetch(base + "/api/print-pdf",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(input)});
    assert.equal(r.status, expected);
    if(expected === 200) assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0,5).toString(), "%PDF-");
}
(async()=>{
    await verify({url:"http://document:8000/"},200);
    await verify({html:"<h1>Isolated screenshot</h1>",cssSelector:"h1"},200);
    await verify({html:'<img src="http://192.0.2.10/image">'},403);
    await verify({url:"https://[2001:db8::8]/"},403);
    console.log("Verified isolated HTTP rendering, screenshot PDF, IPv4/IPv6 rejection and direct socket isolation");
})().catch(error=>{console.error(error);process.exitCode=1;});
JS
