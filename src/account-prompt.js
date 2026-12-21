export const microsoftAccountPrompt=(open,kind='room-invite')=>({
 kind,title:'Microsoft account required',
 body:"To use this feature, you'll need to sign in with a Microsoft account. If you don't have one, we'll help you create one. It should only take a moment.",
 confirm:'sign in',onConfirm:()=>open('accounts')
});
