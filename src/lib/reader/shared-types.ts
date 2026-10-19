export type SharedUpload={id:string;bookId:string;title:string;author:string;filename:string;bytes:number;sha256:string;createdAt:string;mine:boolean;canDelete:boolean};
export type UploadPage={items:SharedUpload[];page:number;pages:number;total:number;pageSize:number};
