// Read only the mi_safe log, oldest rotated file first, via stdin.
import {createInterface} from 'node:readline'
const result={requests:0,serverErrors:0,http502:0,http503:0,limited:0,invalid:0}
for await(const line of createInterface({input:process.stdin})){
  const m=/^(\S+) [A-Z]+ (\d{3}) [\d.]+ [0-9, -]+$/.exec(line)
  if(!m||!Number.isFinite(Date.parse(m[1]))){result.invalid++;continue}
  result.first??=m[1]
  result.last=m[1]
  const code=Number(m[2])
  result.requests++
  if(code>=500)result.serverErrors++
  if([502,503].includes(code))result['http'+code]++
  if(code===429)result.limited++
}
result.failureRate=result.requests?result.serverErrors/result.requests:null
console.log(JSON.stringify(result))
if(!result.requests||result.serverErrors||result.invalid)process.exitCode=1
