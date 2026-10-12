export const avatars=[
 {id:'fox',label:'小狐狸'}, {id:'bear',label:'小棕熊'}, {id:'rabbit',label:'小兔子'},
 {id:'panda',label:'熊猫'}, {id:'sheep',label:'小绵羊'}, {id:'dog',label:'垂耳小狗'},
] as const;
export type Avatar=typeof avatars[number]['id'];
