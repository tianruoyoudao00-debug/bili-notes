function redactSecrets(value,secrets=[]){
  let text=String(value??'');
  for(const secret of secrets)if(typeof secret==='string'&&secret.trim().length>=4)text=text.split(secret).join('[REDACTED]');
  return text.replace(/\bBearer\s+[^\s"'<>]+/gi,'Bearer [REDACTED]')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,})\b/g,'[REDACTED]');
}
module.exports={redactSecrets};
