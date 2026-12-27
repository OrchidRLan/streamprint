// Restore the two measured receipt-to-commit traces for each CPU trial.
// Preserve the occasional millisecond between receipt and immediate write.
function expandTrials(reference, recordings) {
  return recordings.map(([times,changes,batches]) => {
    const received = times.map((time,i)=>[time,reference[i][1]])
    const exceptions = new Map(changes)
    const writes = received.map(([time,size],i)=>[exceptions.get(i) ?? time,size])
    const pair = committed => ({version:1,kind:'receipt-commit',received,committed})
    return {immediate:pair(writes),frame:pair(batches)}
  })
}

if (typeof module !== 'undefined') module.exports = {expandTrials}
